# 标准库导入
import hashlib
import hmac
import logging
from pathlib import Path

# 第三方库导入
import httpx
from fastapi import Depends, FastAPI, Request, Header
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, FileResponse

# 本地模块导入
from helper.config import (
    UI_DIST_PATH,
    OFFICE_AI_BRIDGE_PATH,
    DOOTASK_AI_GATEWAY_URL,
    DOOTASK_AI_INSTANCE_ID,
    APP_KEY,
)
# /embeddings 专用派生密钥：sha256(APP_KEY:embeddings)。
# 供 Manticore Auto Embeddings 写入表定义使用，避免主程序 APP_KEY（Laravel 主密钥）
# 落入搜索引擎的元数据/数据卷；泄露派生值无法反推 APP_KEY，且只授予向量化调用权限。
_EMBEDDINGS_DERIVED_KEY = (
    hashlib.sha256(f"{APP_KEY}:embeddings".encode()).hexdigest() if APP_KEY else ""
)

# 单条向量化输入的字符上限。主程序侧存储上限更大（文件 100000 / 消息与任务 50000，
# 见 dootask 仓库 ManticoreFile/Msg/Task 的 MAX_CONTENT_LENGTH），超出部分在此截断。
_EMBEDDING_INPUT_MAX_CHARS = 30000


def _key_equal(token: str, expected: str) -> bool:
    """常数时间比较；先编码为 bytes——str 版 compare_digest 遇到非 ASCII 字符会抛
    TypeError（请求头按 latin-1 解码可携带任意字节），导致鉴权路径 500 而非 401。"""
    return hmac.compare_digest(token.encode("utf-8"), expected.encode("utf-8"))

from helper.admin_auth import bearer, require_admin
from helper.lifespan import lifespan_context
from helper.models import (
    ModelListError,
    get_models_list,
)
from helper.utils import get_swagger_ui
from helper.mcp import (
    MCPConfigError,
    load_mcp_config_data,
    save_mcp_config_data,
)
from engine import api as engine_api
from engine import legacy as engine_legacy
from engine import skills as engine_skills

# 日志配置
logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(name)s - %(levelname)s - %(message)s',
    handlers=[
        logging.StreamHandler()  # 输出到控制台
    ]
)
logger = logging.getLogger("ai")

# 工具函数
def ui_assets_available() -> bool:
    """检查 UI 资源是否可用"""
    return UI_DIST_PATH.exists() and UI_DIST_PATH.is_dir()

# FastAPI 应用初始化
app = FastAPI(
    title="AI Chat API",
    description="基于AI的聊天服务API",
    version="1.0.0",
    lifespan=lifespan_context
)

# 中间件配置
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# 引擎接口：/runs + /invoke
app.include_router(engine_api.router)
app.include_router(engine_legacy.router)

@app.get('/')
async def root():
    """返回 UI 页面的入口或简单的健康提示。"""
    if not ui_assets_available():
        return JSONResponse(content={"message": "DooTask AI service"}, status_code=200)
    return FileResponse(UI_DIST_PATH / 'index.html')

@app.get('/ui/')
@app.get('/ui/{path:path}')
async def ui_assets(path: str = 'index.html'):
    """提供静态 UI 文件，若不存在则返回默认 index.html。"""
    if not ui_assets_available():
        return JSONResponse(content={"error": "UI assets not available"}, status_code=404)

    safe_path = path.lstrip("/")
    target = UI_DIST_PATH / safe_path
    if target.exists() and target.is_file():
        return FileResponse(target)

    return FileResponse(UI_DIST_PATH / 'index.html')


@app.get('/assets/office-ai-bridge/{path:path}')
async def office_ai_bridge_assets(path: str):
    """提供 OnlyOffice 后台桥接插件静态资源（含浅/深色多倍率右键 AI 图标）。"""
    base = OFFICE_AI_BRIDGE_PATH.resolve()
    if not base.exists() or not base.is_dir():
        return JSONResponse(content={"error": "Office AI bridge assets not available"}, status_code=404)

    safe_rel = path.lstrip("/")
    if not safe_rel:
        return JSONResponse(content={"error": "Not found"}, status_code=404)

    try:
        target = (base / safe_rel).resolve()
        target.relative_to(base)
    except ValueError:
        return JSONResponse(content={"error": "Forbidden"}, status_code=403)

    if not target.exists() or not target.is_file():
        return JSONResponse(content={"error": "Not found"}, status_code=404)

    return FileResponse(target)

@app.get('/models/list', dependencies=[Depends(require_admin)])
async def models_list(type: str = '', base_url: str = '', key: str = '', agency: str = ''):
    """返回可以用于前端展示的模型列表。"""
    model_type = type.strip()
    base_url = base_url.strip()
    key = key.strip()
    agency = agency.strip()

    try:
        data = get_models_list(
            model_type,
            base_url=base_url or None,
            key=key or None,
            agency=agency or None,
        )
    except ModelListError as exc:
        return JSONResponse(content={"code": 400, "error": str(exc)}, status_code=400)
    except Exception as exc:  # pragma: no cover - defensive logging
        import logging
        logger = logging.getLogger(__name__)
        logger.exception("Failed to get model list")
        return JSONResponse(content={"code": 500, "error": "获取失败"}, status_code=500)

    return JSONResponse(content={"code": 200, "data": data}, status_code=200)

# ---- 设置页接口：模型列表、官方厂商账号、MCP 配置 ----
# 都要求管理员应用令牌（Authorization: Bearer，见 helper/admin_auth）。
# 官方厂商账号代理（前端 → 插件 → AppStore，规避 CORS、隐藏实例 ID）的网关令牌放在 X-Gateway-Token。

async def _gateway_call(method: str, path: str, json_body=None, token: str = ""):
    if not DOOTASK_AI_GATEWAY_URL:
        return JSONResponse(content={"code": 500, "error": "AI 网关未配置"}, status_code=500)
    url = f"{DOOTASK_AI_GATEWAY_URL}/api/v1/ai/account{path}"
    headers = {"Content-Type": "application/json"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    try:
        async with httpx.AsyncClient(timeout=20) as client:
            resp = await client.request(method, url, json=json_body, headers=headers)
        return JSONResponse(content=resp.json(), status_code=resp.status_code)
    except httpx.HTTPError as exc:
        return JSONResponse(content={"code": 502, "error": f"网关请求失败：{exc}"}, status_code=502)


@app.get('/gateway/config', dependencies=[Depends(require_admin)])
async def gateway_config():
    """暴露网关地址供前端写入 dooai_base_url（= gateway/v1）。"""
    return JSONResponse(content={"code": 200, "data": {
        "gateway_url": DOOTASK_AI_GATEWAY_URL,
        "base_url": (DOOTASK_AI_GATEWAY_URL + "/v1") if DOOTASK_AI_GATEWAY_URL else "",
        "instance_id": DOOTASK_AI_INSTANCE_ID,
        "configured": bool(DOOTASK_AI_GATEWAY_URL),
    }})


@app.post('/gateway/provision', dependencies=[Depends(require_admin)])
async def gateway_provision(request: Request):
    """按安装实例自助开通匿名账号，返回 gateway_token。"""
    try:
        body = await request.json()
    except Exception:
        body = {}
    if not isinstance(body, dict):
        body = {}
    payload = {"instance_id": DOOTASK_AI_INSTANCE_ID}
    # 透传前端上报的站点 origin（容器内仅见内网地址，故由面板提供）
    if body.get("site_origin"):
        payload["site_origin"] = body["site_origin"]
    return await _gateway_call("POST", "/provision", json_body=payload)


@app.post('/gateway/login', dependencies=[Depends(require_admin)])
async def gateway_login(request: Request):
    body = await request.json()
    if not isinstance(body, dict):
        body = {}
    # 注入本实例 ID：后端在“名下 0 个 AI 账号”时据此绑定/新建本实例账号
    body.setdefault("instance_id", DOOTASK_AI_INSTANCE_ID)
    return await _gateway_call("POST", "/login", json_body=body)


@app.post('/gateway/claim', dependencies=[Depends(require_admin)])
async def gateway_claim(request: Request, gateway_token: str = Header(default="", alias="X-Gateway-Token")):
    body = await request.json()
    return await _gateway_call("POST", "/claim", json_body=body, token=gateway_token)


@app.post('/gateway/logout', dependencies=[Depends(require_admin)])
async def gateway_logout(gateway_token: str = Header(default="", alias="X-Gateway-Token")):
    return await _gateway_call("POST", "/logout", token=gateway_token)


@app.post('/gateway/email/send', dependencies=[Depends(require_admin)])
async def gateway_email_send(request: Request, gateway_token: str = Header(default="", alias="X-Gateway-Token")):
    body = await request.json()
    return await _gateway_call("POST", "/email/send", json_body=body, token=gateway_token)


@app.get('/gateway/overview', dependencies=[Depends(require_admin)])
async def gateway_overview(gateway_token: str = Header(default="", alias="X-Gateway-Token")):
    return await _gateway_call("GET", "/overview", token=gateway_token)


@app.post('/gateway/checkout-link', dependencies=[Depends(require_admin)])
async def gateway_checkout_link(gateway_token: str = Header(default="", alias="X-Gateway-Token")):
    return await _gateway_call("POST", "/checkout-link", token=gateway_token)


@app.get('/skills', dependencies=[Depends(require_admin)])
async def skills_catalog():
    """员工可选的技能：内置技能 + 已启用的外部工具。"""
    try:
        servers = load_mcp_config_data().get("mcps") or []
    except MCPConfigError as exc:
        logger.error(f"Failed to read MCP config: {exc}")
        servers = []
    return JSONResponse(content={"code": 200, "data": engine_skills.catalog(servers)})


@app.get('/mcp/config', dependencies=[Depends(require_admin)])
async def get_mcp_config():
    """获取MCP配置列表"""
    try:
        data = load_mcp_config_data()
        return JSONResponse(content={"code": 200, "data": data})
    except MCPConfigError as exc:
        logger.error(f"Failed to read MCP config: {exc}")
        return JSONResponse(content={"code": 500, "error": "Failed to read MCP config"}, status_code=500)

@app.post('/mcp/config', dependencies=[Depends(require_admin)])
async def save_mcp_config(request: Request):
    """保存MCP配置列表"""
    try:
        data = await request.json()
        if not isinstance(data, dict):
            return JSONResponse(content={"code": 400, "error": "Invalid MCP config payload"}, status_code=400)
        save_mcp_config_data(data)
        return JSONResponse(content={"code": 200, "data": {"message": "ok"}})
    except MCPConfigError as exc:
        logger.error(f"Failed to save MCP config: {exc}")
        return JSONResponse(content={"code": 500, "error": "Failed to save MCP config"}, status_code=500)

@app.post('/kb/reindex')
async def kb_reindex(request: Request,
                     authorization: str = Header(default=""),
                     x_app_key: str = Header(default="", alias="X-App-Key")):
    """手动触发 ai-kb 入库（免重启即时生效；容器启动时也会自动 reconcile 对账）。

    认证：header Authorization: Bearer <APP_KEY> 或 X-App-Key，须与环境变量 APP_KEY 一致
    （与 /embeddings 同一把主程序全局密钥）。
    Body (JSON):
        - paths: 相对 KB_CONTENT_DIR 的 markdown 路径列表（incremental 模式用）
        - mode:  "reconcile"（默认，按文件 hash 对账增量收敛）
                 / "incremental"（仅指定 paths）/ "full"（全量重建）
        - apps:  已安装应用清单 [{id,version}]（AppStore 广播事件下发的通用 INSTALLED_APPS）。
                 reconcile/full 时作为已装应用 KB 的真相源；省略则沿用上次持久化的清单。
    """
    if not APP_KEY:
        return JSONResponse(content={"code": 500, "error": "APP_KEY not configured"}, status_code=500)
    if not _key_equal(bearer(authorization) or x_app_key, APP_KEY):
        return JSONResponse(content={"code": 401, "error": "invalid app key"}, status_code=401)

    if not getattr(app.state, "kb_loaded", False):
        return JSONResponse(content={"code": 503, "error": "ai-kb not initialized"}, status_code=503)

    try:
        body = await request.json()
    except Exception:
        body = {}

    paths = body.get("paths") if isinstance(body, dict) else None
    apps = body.get("apps") if isinstance(body, dict) else None
    if apps is not None and not isinstance(apps, list):
        apps = None
    mode = (body.get("mode") if isinstance(body, dict) else None) or ("incremental" if paths else "reconcile")

    try:
        from helper.kb.ingest import ingest_paths, ingest_all, reconcile
        if mode == "full":
            result = await ingest_all(installed_apps=apps)
        elif mode == "incremental" and paths:
            result = await ingest_paths(paths)
        else:
            result = await reconcile(installed_apps=apps)
    except Exception as exc:
        logger.exception("kb_reindex failed")
        return JSONResponse(content={"code": 500, "error": str(exc)}, status_code=500)

    return JSONResponse(content={"code": 200, "data": result})


@app.post('/embeddings')
async def embeddings(request: Request,
                     authorization: str = Header(default=""),
                     x_app_key: str = Header(default="", alias="X-App-Key")):
    """OpenAI 兼容的向量化端点（服务端到服务端，供主程序 Manticore 搜索复用免费向量模型）。

    认证：header Authorization: Bearer <token> 或 X-App-Key，token 须等于环境变量 APP_KEY
    或派生密钥 sha256(APP_KEY:embeddings)（后者供 Manticore Auto Embeddings 使用）。
    Body (JSON):
        - input: 字符串或字符串数组；先做 30000 字符外层保护，再由 Embedder 按 token 截断。
    复用知识库的 Embedder（网关 → 兜底、重试），模型固定为插件 EMBEDDING_MODEL，
    不受 RAG_ENABLED 影响（搜索独立于 KB RAG）。
    返回：{"data":[{"index":i,"embedding":[...]}...], "model":..., "dimensions":N}
    """
    if not APP_KEY:
        return JSONResponse(content={"code": 500, "error": "APP_KEY not configured"}, status_code=500)
    token = bearer(authorization) or x_app_key
    if not (_key_equal(token, APP_KEY)
            or _key_equal(token, _EMBEDDINGS_DERIVED_KEY)):
        return JSONResponse(content={"code": 401, "error": "invalid app key"}, status_code=401)

    try:
        body = await request.json()
    except Exception:
        body = {}
    raw = body.get("input") if isinstance(body, dict) else None
    if isinstance(raw, str):
        texts = [raw]
    elif isinstance(raw, list) and all(isinstance(t, str) for t in raw):
        texts = raw
    else:
        return JSONResponse(content={"code": 400, "error": "input must be a string or array of strings"}, status_code=400)

    if not texts:
        from helper.kb.embeddings import model_name
        return JSONResponse(content={"code": 200, "data": [], "model": model_name(), "dimensions": 0})

    # 外层字符保护避免对超大全文做无意义的 token 编码；模型边界由 Embedder 按 token 控制。
    texts = [t[:_EMBEDDING_INPUT_MAX_CHARS] for t in texts]

    try:
        from helper.kb.embeddings import get_embedder, model_name
        vecs = await get_embedder().encode(texts)
    except Exception as exc:
        logger.exception("embeddings failed")
        return JSONResponse(content={"code": 500, "error": str(exc)}, status_code=500)

    data = [{"index": i, "embedding": v} for i, v in enumerate(vecs)]
    dim = len(vecs[0]) if vecs else 0
    return JSONResponse(content={"code": 200, "data": data, "model": model_name(), "dimensions": dim})


@app.get('/health')
async def health():
    """执行 Redis 等资源的简单健康检查。"""
    try:

        await app.state.redis_manager.client.ping()
        return JSONResponse(content={"status": "healthy", "redis": "connected"}, status_code=200)
    except Exception as e:
        return JSONResponse(content={"status": "unhealthy", "error": str(e)}, status_code=500)

@app.get('/swagger')
async def swagger():
    """返回内置的 Swagger UI 页面。"""
    return get_swagger_ui()

@app.get('/swagger.yaml')
async def swagger_yaml():
    """提供 Swagger YAML 描述文件。"""
    static_file_path = Path(__file__).resolve().parent / "static" / "swagger.yaml"
    return FileResponse(static_file_path)

if __name__ == '__main__':
    import uvicorn
    uvicorn.run("main:app", host='0.0.0.0', port=8080,reload=True)
