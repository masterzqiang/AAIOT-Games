# 把一次修改交给同学复查

从一个同学能重复的例子开始。比如「14 男 10 女，导入时只看得到混双数，想在确认名单前看见男双还有两队」。写清楚在哪一页、点了什么、看到什么。需要名单时用 [players.tsv](examples/data/players.tsv)。

## 建分支，跑一遍原来的测试

```sh
git switch -c feature/roster-summary
npm ci
npm test
```

按[第三章](docs/03-动手改一个功能.md)先给导入页加测试，再改页面。如果想对照参考实现，可以读 [lesson-03.patch](examples/lesson-03.patch)。在一份尚未手改的练习分支上，也能直接运行 `git apply --check examples/lesson-03.patch`，确认能应用后再用 `git apply examples/lesson-03.patch`。

修改 `domain` 或 `server` 后先跑 `npm run build`，再单独运行目标测试。修改已生成的文件会在下次构建时被覆盖。图鉴内容在 `examples/data`，正式客户端的请求模板在 `scripts`，本机演示的入口在 `simulator/local.ts`。

## 提交第三章的改动

```sh
npm run verify
git add miniprogram/host/import/import.ts miniprogram/host/import/import.wxml tests/import-summary.test.mjs
git diff --cached --stat
git diff --cached
npm run check:source
git commit -m "在导入页预览混双、男双和女双的队数"
```

`check:source` 读取 Git 暂存版本，检查常见配置、密钥格式、示例数据摘要和相对链接。图片不会做文字识别，请逐张看一遍。改示例名单时，先确认仍为虚构数据，再同步 [demo-hashes.json](scripts/demo-hashes.json)，摘要按 UTF-8 和 LF 换行计算。

提交说明可以写成这样。

> 导入 14 男 10 女时，确认前能看见 10 队混双和 2 队男双。删一行或出现重名时隐藏队数。重新打开已保存的名单，三项队数仍然显示。测试覆盖了编辑和重新打开两条路径。

只写自己验证过的现象。若还没看过窄屏效果，就把机型和要看的位置写给复查的人。涉及账号、登录或邀请码的问题，先在组内私下联系维护者，不要把凭据和原始请求贴进公开 Issue。
