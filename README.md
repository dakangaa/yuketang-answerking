# 雨课堂答题王

面向雨课堂网页版的 Tampermonkey 脚本。老师发布课堂题目后，脚本可以发出提醒、调用配置好的 AI 接口生成参考答案，并按当前课堂的设置自动提交。支持 `yuketang.cn` 及其子域名。

## 安装

1. 在浏览器中安装 [Tampermonkey（篡改猴）](https://www.tampermonkey.net/)。
2. 打开 [GitHub 上的用户脚本](https://raw.githubusercontent.com/dakangaa/yuketang-answerking/main/yuketang-answerking.user.js)，在 Tampermonkey 的确认页面点击「安装」或「更新」。
3. 打开或刷新雨课堂网页，点击右下角的「雨课堂答题王」悬浮条。需要 AI 作答时，在设置中填写接口服务、API key 和模型。

从 GitHub 安装后，Tampermonkey 会按照自身的更新设置检查仓库 `main` 分支。早期的手动安装版关闭了更新检查，可打开安装链接覆盖一次。

## 功能

- **来题提醒**。监听课堂 WebSocket 消息，从网页请求和课件数据补全题干、选项及图片。支持提示音、桌面通知、标签页标题闪烁和 ntfy 推送。
- **AI 参考答案**。支持文本题和图片题，可在来题时自动识别，也可在题目详情手动重新识别、查看理由和复制答案。
- **课堂自动提交**。支持单选、多选和简答题。脚本会检查作答是否仍开放、是否已有提交，以及选择题的选项字母与原文是否对应。题目详情会显示提交结果或跳过原因。
- **题目回看与自检**。悬浮面板保留当前页面最近三道题及其 AI 结果，并提供模拟来题、测试通知、测试答题和调试日志。

## 使用

1. 登录雨课堂网页版，进入课堂并打开「雨课堂答题王」悬浮面板。
2. 在设置中选择提醒方式。使用 ntfy 时，填写服务器地址和手机端订阅的 topic，再点击「测试推送」。
3. 如需 AI 参考答案，选择接口服务并填写 API key 和模型。内置 OpenAI、DeepSeek 和智谱 AI 预设，也可填写自定义 OpenAI 兼容接口地址。可以获取模型列表或手动填写模型名称。图片题需要支持图片输入的模型。
4. 使用「测试连接」和「模拟来题」检查配置。也可在「自定义提示词」中输入自己的答题要求，脚本会将它随题目发送给 AI 接口。提示词保存在 Tampermonkey 本地设置中，项目根目录的 `prompts/` 可用于保存本地副本。

获取模型列表需要接口支持 `/models`。自动提交需要同时开启「来题自动调用 AI 识别」和「本课堂自动提交 AI 答案」，并完成 AI 配置。**进入课堂时，自动提交默认勾选**。取消勾选对当前课堂页面生效，刷新页面或换课后会恢复默认勾选。手动重新识别只更新面板中的参考答案。

## 数据与权限

- API key 和脚本设置保存在 Tampermonkey 本地存储中。AI 请求使用 API key 向所选接口认证，并发送题干、选项和可能包含的图片。图片优先以 URL 发送，部分请求失败时会将图片转为内存中的 Base64 数据再试。
- 题目与 AI 结果保存在当前页面内存中。启用 ntfy 后，通知及课堂链接会发送到配置的 ntfy 服务器。
- 脚本通过 `unsafeWindow` 观察课堂事件，并在自动提交时使用当前网页的登录会话。`@connect *` 用于访问用户自定义的 AI 接口和 ntfy 地址。
- 调试日志可能包含课堂消息和页面链接，分享前请先移除真实课堂内容及凭据。

## 开发与测试

主脚本为 `yuketang-answerking.user.js`。核心测试通过 Node.js 模拟浏览器、课堂消息和接口响应，覆盖课件解析、来题去重、AI 请求与答案提交。无需安装依赖。

发布新版时，同步提高脚本头部的 `@version` 和脚本内部显示的版本号，然后推送到 `main`。

```bash
node --check yuketang-answerking.user.js
node test/test-core.mjs
```

## 许可证

本项目与雨课堂官方无关，采用 [MIT 许可证](./LICENSE)。AI 答案可能有误，请自行核对，并遵守所在课程的使用规定。

## 致谢

- [Fl4tsnark/yuketang-lite](https://github.com/Fl4tsnark/yuketang-lite) 是本项目的上游，提供了来题监听、通知面板和 AI 参考答案功能的基础。
- [ZaytsevZY/yuketang-helper-auto](https://github.com/ZaytsevZY/yuketang-helper-auto) 为本项目理解雨课堂的课堂事件和作答流程提供了参考。
