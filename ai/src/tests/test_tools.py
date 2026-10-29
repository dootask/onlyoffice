# tests/test_tools.py


class TestLoadBuiltinTools:
    """Tests for load_builtin_tools."""

    def test_rag_enabled(self, mocker, monkeypatch):
        from helper.tools import load_builtin_tools

        monkeypatch.setenv("RAG_ENABLED", "true")
        tools = load_builtin_tools(mocker.AsyncMock())
        assert [t.name for t in tools] == ["search_help_docs"]

    def test_rag_disabled(self, mocker, monkeypatch):
        from helper.tools import load_builtin_tools

        monkeypatch.setenv("RAG_ENABLED", "false")
        assert load_builtin_tools(mocker.AsyncMock()) == []
