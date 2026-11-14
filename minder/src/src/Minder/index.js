import './static/kity'
import './static/kityminder.core.min'
import "hotboxkit/less/hotbox.less"
import './dark.css'
import {setDarkTheme} from './darkTheme'
import Editor from './minder'

const MindEditor = {
    Minder: Editor
};

const install = function (Vue, opts = {}) {
    Object.keys(MindEditor).forEach((key) => {
        Vue.component(key, MindEditor[key]);
    });
};

// auto install
if (typeof window !== 'undefined' && window.Vue) {
    install(window.Vue);
}
export {setDarkTheme};
export default Object.assign(MindEditor, {install});   // eslint-disable-line no-undef
