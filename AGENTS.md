# Windtrace 开发约定
本仓库仅服务于《风息之刃》。继承用户级网络和隔离约束。运行仅需本地浏览器。不要改动外部项目或网络配置。
使用 npm ci、npm run dev、npm run build 和 npm test。通过正常游戏输入在浏览器实测。每阶段保留检查记录。修改判定或动画时同时验证对应刀路及边界。
Windtrace 改动通过验收后，默认合入 main，由 GitHub Actions 部署试玩页，并核对线上加载的是该版本。
