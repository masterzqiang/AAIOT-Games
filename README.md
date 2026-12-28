# 好球搭档！ · AAIOT Games

给 24 人羽毛球双打赛用的微信小程序。组织者导入名单，系统优先组成混双，把 12 支队伍分到四个小组。选手用六位邀请码认领自己的号码，揭晓搭档、约定前后场、一起起队名。两片场地分别交分，小组排名和淘汰赛对阵随之更新。

<p align="center">
  <img src="docs/images/home.png" width="23%" alt="07 号选手的赛事首页">
  <img src="docs/images/score.png" width="23%" alt="组织者核对 A 组比分">
  <img src="docs/images/board.png" width="23%" alt="小组赛和四强对阵">
  <img src="docs/images/book.png" width="23%" alt="接入视频后的技能图鉴">
</p>

截图来自本地演示，人物和比分均为样例。图鉴自带 12 张技能卡和 4 张战术图。上图的播放按钮需要自行配置视频。

## 先跑一场

准备 Node.js 24.8.0 和微信开发者工具。在含有 `package.json` 的目录执行以下两条命令。

```sh
npm ci
npm test
```

测试会先构建小程序。打开微信开发者工具，导入**仓库根目录**，使用测试号或自己的 AppID。点「去找我的搭档」→「揭晓我的搭档」，07 号的搭档应该是 16 号。点左上角「演示数据」可以切到组织者，或直接看完赛结果。演示数据存放在本机，不需要服务器、云环境或微信密钥。

想看一次新的随机配对？切到「组织者」，从「我的赛事」新建一场，导入示例名单并锁定。系统一次抽完 12 队，先后进入小程序的次序不影响结果。

## [跟着代码办一次比赛](docs/README.md)

[下载离线版开发教程](https://github.com/masterzqiang/AAIOT-Games/raw/refs/heads/main/docs/好球搭档-开发教程.html)。保存为 HTML 后用浏览器打开。文中的代码可以直接复制，点文件名就能翻到对应源码。

| 你想做什么 | 从这里开始 |
| --- | --- |
| 导入工程、换身份、给第一场比赛记分 | [01　先在电脑上办一场球赛](docs/01-先在电脑上办一场球赛.md) |
| 追踪一次配对，弄懂并发录分和晋级 | [02　从配对到计分](docs/02-从配对到计分.md) |
| 改导入页，让队数跟着名单变 | [03　动手改一个功能](docs/03-动手改一个功能.md) |
| 找到出错的请求，补测试，接入技能视频 | [04　调试与测试](docs/04-调试与测试.md) |
| 用自己的域名和账号让两台手机加入同一场比赛 | [05　部署到服务器或微信云开发](docs/05-部署与验收.md) |
| 把第一次修改交给组内同学复查 | [参与开发](CONTRIBUTING.md) |

## 源码怎么找

| 目录 | 负责什么 |
| --- | --- |
| [miniprogram](miniprogram/) | 原生页面、组件、样式和客户端请求。`host` 是赛务，`book` 是技能图鉴 |
| [domain](domain/) | 配对、赛程、排名、晋级、比分更正 |
| [server](server/) | 请求校验、事务、邀请码、读写权限，含云函数和自建 HTTP 服务入口 |
| [simulator](simulator/) | 在本机运行同一套赛事服务，提供角色切换和示例进度 |
| [examples/data](examples/data/) | 虚构名单、固定搭档、16 场赛果、比赛规则与技能卡内容 |
| [scripts](scripts/) · [tests](tests/) | 构建、检查、页面测试和 SQLite 集成测试 |
| [cloud](cloud/) · [cloudfunctions](cloudfunctions/) · [deploy](deploy/) | 云数据库权限、SDK 锁文件、Nginx 示例和备份工具 |

## 常用命令

| 命令 | 用途 |
| --- | --- |
| `npm run build` | 生成本地配置、演示引擎、规则和图鉴内容 |
| `npm run demo` | 在终端复现实验课的八段代码，观察配对、排名和比分更正 |
| `npm test` | 构建、类型检查、规则样例和 Node 测试 |
| `npm run verify` | 完成上述测试，再检查两种云函数构建、自建版和 HTTP / SQLite 集成 |
| `npm run check:source` | 提交前核对 Git 暂存区、示例名单、敏感配置和文档链接 |

`project.config.example.json` 是公共模板。首次构建后，个人设置保存在 Git 忽略的 `project.config.json`。发布用的工程在 `dist` 下单独生成。部署变量和上传目录见[第五章](docs/05-部署与验收.md)。

## 许可

项目源码及教程文字使用 [MIT 许可](LICENSE)。图片、字体、视频和第三方代码的说明见 [素材与依赖](NOTICE.md)。
