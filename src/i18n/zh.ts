// 简体中文字典：全站文案的基准，Dict 就是 typeof zh。
// 类型层面真正成立的保证（tsc --noEmit 检查，负向用例见 tests/dictTypes.test.ts）：
// - en 必须通过 defineDict() 定义：每一层的键集合都要与 zh 完全一致，缺键、多键都会报错；
//   包括 colorNames（键为 ColorId）、device（键为 Device）、words（键为 WordId）。
// - 叶子的形状一致：字符串对字符串，函数的参数类型对函数的参数类型。
// 不在类型保证内：{占位} 在两种语言里是否一致、文案是否空白（由 tests/i18n.test.ts 部分覆盖）。
// 约定：
// - 键按命名空间分：common.*（全站共用）、nav.*（导航与房间元信息）、relay.* / sandbox.* / surgery.*（各房间自己的）。
// - 需要插值的写成函数；需要嵌入元素（<code>、<b>）的写成带 {占位} 的字符串，用 i18n/index.ts 的 rich() 渲染。
// - 报错原文（VM 抛出的英文信息、服务端 reason 码）不进字典，原样显示。
import type { AttackId } from '../vm/attacks.ts'
import type { CartId } from '../vm/surgery.ts'
import type { ColorId, Device, WordId } from '../vm/choices.ts'
import type { Summary, Verdict } from '../vm/sandboxTypes.ts'

export const zh = {
  common: {
    siteName: 'Psychoscript 接力站',
    meta: {
      /** <html lang> 的值。 */
      htmlLang: 'zh-CN',
      ogLocale: 'zh_CN',
      title: 'Psychoscript 接力站 · 一个没跑完的程序',
      description:
        '一段停在 await nextVisitor() 的 JavaScript，运行状态存成快照放在服务器上。你接住它，它在你的浏览器里恢复、加一颗星、再挂起交给下一个人。另有快照手术台与沙箱靶场。',
      ogTitle: '一个没跑完的程序 · Psychoscript 接力站',
      ogDescription: '这段程序停在一行代码上等你。接住它，它在你的浏览器里醒来，加一颗星，再把快照交给下一个人。',
      /** og:image 绝对地址（对应 public/ 下，1200×630，各语言各一张）。 */
      ogImage: 'https://psychoscript-relay.jiangding.workers.dev/og.png',
      ogImageAlt: '接力房间首屏：深色夜空里由读者的星星连成的星座，旁边是「接住它」按钮',
    },
    /** 页面标题：房间名 · 站名。 */
    pageTitle: (room: string, site: string) => `${room} · ${site}`,
    skipToContent: '跳到正文',
    /** 懒加载的房间（异步块）加载失败时的提示，如发版后旧块 404。 */
    roomLoadError: {
      text: '页面资源加载失败，可能是网站刚更新过。刷新页面再试一次。',
      reload: '刷新页面',
    },
    footer: {
      storage: '快照存放在 Cloudflare · 程序在读者浏览器里运行',
      /** {version} = 运行时版本（取自 genesis 基准的 build）。原在顶栏，0.2.0 挪到页脚。 */
      credit: 'Psychoscript by OpenCode · MIT · npm {version}',
    },
    device: { mobile: '手机', desktop: '桌面' } satisfies Record<Device, string>,
    /** 语言切换按钮：显示的是「切过去之后」的语言。 */
    langSwitch: { text: 'EN', label: 'Switch to English' },
    /** 手术台、靶场顶部的三步说明（src/ui/RoomGuide.tsx）的行标题。 */
    guide: { label: '三步说明', scene: '场景', try: '你来试', meaning: '这说明什么' },
  },

  nav: {
    brandLabel: 'Psychoscript 接力站，回到接力',
    roomsLabel: '房间',
    rooms: {
      relay: { name: '接力', short: '接力', title: '一个没跑完的程序' },
      surgery: {
        name: '快照手术台',
        short: '手术台',
        title: '快照手术台',
      },
      sandbox: {
        name: '沙箱靶场',
        short: '靶场',
        title: '沙箱靶场',
      },
    },
  },

  relay: {
    roomLabel: '房间 01 · 接力',
    title: '一个没跑完的程序',
    /** {code} = await nextVisitor() */
    leadLong:
      '这段 JavaScript 停在 {code} 这一行，整个运行状态存在服务器上。你接住它，它就在你的浏览器里醒过来，在夜空里加一颗你的星，然后再挂起，交给下一个人。',
    leadShort: '它停在一行代码上等你。接住它，它就在你手机里醒来，加一颗星，再交给下一个人。',

    state: {
      suspended: '挂起中',
      resuming: '恢复中',
      running: '运行中',
      handingOff: '交棒中',
      handedOff: '已交棒',
      retrying: '重新接棒',
      waking: '醒来中…',
      parked: '停在这里',
    },
    cta: {
      catch: '接住它',
      working: '接力中…',
      again: '再接一棒',
      retry: '再试一次',
      continueWith: '用这一棒继续',
      local: '在本机接一棒',
      /** 页面还在读取快照时。 */
      loading: '读取中…',
      /** 同网段被拒（self-extend）后：次要按钮，点了会再试着交一次棒。 */
      selfExtendRetry: '再试一次',
    },
    howLink: '它是怎么做到的',
    otherRoomsLabel: '另外两个房间',

    figure: {
      labelLong: ' · 程序变量，不是图片',
      labelShort: (max: number) => ` · 最近 ${max} 颗`,
      count: (max: number, n: string) => `最近 ${max} 颗 · ${n} / ${max}`,
      /** {sky} = sky，{max} = 120 */
      caption: '每颗星是 {sky} 数组里的一个元素，最多保留 {max} 颗，最旧的先淡出。新星由程序连到离它最近的那颗旧星。',
      notice: '快照没能取回',
    },

    telemetry: {
      label: '服务器记录',
      batonUnknown: '第 — 棒',
      /** {colo} 机房（加粗），{device} 设备 */
      lastHandoff: '上一棒交接于 {colo} · {device}',
      /** {size} 加粗 */
      snapshot: '快照 {size} / gzip {gz}',
      resume: '本机恢复 {ms}',
      current: '当前',
      lastHandoffAt: '上一棒交接于',
      nobodyYet: '还没有人',
      size: '快照大小',
      resumeTime: '本机恢复耗时',
      afterCatch: '接住后显示',
      resumePlusStep: '恢复 + 跑一步',
    },

    picker: {
      color: '星色',
      word: '一个词',
      toggle: (word: string, open: boolean) => `你的星：${word}，点击${open ? '收起' : '更换'}星色和词`,
      colorNames: {
        '#f5a623': '琥珀',
        '#ff6b6b': '珊瑚红',
        '#4ecdc4': '青绿',
        '#6c8cff': '天蓝',
        '#c792ea': '淡紫',
        '#7bd88f': '草绿',
        '#ffd166': '暖黄',
        '#f4f1ea': '月白',
      } satisfies Record<ColorId, string>,
    },
    /** 预设词：键是快照里存的 ID（src/vm/choices.ts），只增不删。 */
    words: {
      w01: '你好',
      w02: '晚安',
      w03: '路过',
      w04: '接住了',
      w05: '下一棒',
      w06: '在路上',
      w07: 'hello',
      w08: '加油',
      w09: '谢谢',
      w10: '慢慢来',
      w11: '平安',
      w12: '晴天',
    } satisfies Record<WordId, string>,

    status: {
      conflictHead: '有人比你快一步，已拿到最新的一棒',
      conflictFrom: (where: string) => ` · 来自 ${where}`,
      conflictExhausted: '连着几次都被人抢先。你选的星色和词还在，点下面的按钮换到最新快照再接一次。',
      conflictRetrying: '你选的星色和词还在，正在换到最新快照上再跑一次。',
      readOnlyHead: '服务器暂时不收新的一棒',
      /** n = 每个网络出口每分钟最多上传的次数 */
      readOnlyText: (n: number) => `服务器限流或出了错（每个网络出口一分钟最多上传 ${n} 次）。现在只能看星空，或在本机接一棒，不会上传。`,
      selfExtendHead: '你和上一棒来自同一个网络出口',
      /** 卡片头部的一句话（手机上卡片默认收起时也看得到）。 */
      selfExtendShort: '这一棒没上传，等别人接过一棒再试。',
      selfExtendText: '同一个网络出口不能连着交两棒，所以服务器没收。刚才这一棒只在你的浏览器里跑了，没有上传；等别人接过一棒再试。同一 Wi‑Fi、公司或运营商出口后的人也算同一个出口。',
      /** 手机上状态卡默认只显示标题和关键数字，点开看详情。 */
      more: '详情',
      less: '收起',
      brokenHead: '这一棒暂时坏了',
      brokenText: '最新的快照没能在你的浏览器里恢复，已经报告给服务器，正在等更多读者确认；确认后服务器会退回上一棒。现在显示的是上一棒的星空，接一棒只在本机跑，不会上传。',
      /** 上报没送达（网络或限流）时用这句。 */
      brokenTextUnreported: '最新的快照没能在你的浏览器里恢复，但这次没能把情况报告给服务器（网络或限流）。现在显示的是上一棒的星空，接一棒只在本机跑，不会上传。',
      /** {n} 星的序号 */
      localText: '第 {n} 颗星只在你的浏览器里，没有交给下一个人。',
      incompatibleHead: '这个页面接不上服务器上的快照',
      loadErrorHead: '星空没能加载',
      sendErrorHead: '这一棒没交出去',
      reload: '重新读取',
      resultMeta: (up: string, ms: string) => `上传 ${up} · 本机恢复 ${ms}`,
      resultRetries: (n: number) => ` · 重试 ${n} 次`,
      /** {n} 星的序号，{code} = await nextVisitor() */
      resultText: '你的星是第 {n} 颗。现在程序又停在 {code}，等下一个人。',
    },

    progress: {
      download: '下载快照',
      downloadValue: (gz: string, raw: string) => `${gz} → 解压 ${raw}`,
      downloadEmpty: '空，本机新建',
      resume: '本机恢复',
      land: '星星落下',
      pack: '挂起 · 打包',
      upload: '上传交棒',
      attempt: (n: number) => `第 ${n} 次尝试（换到了最新快照）`,
    },

    sky: {
      describeLoading: '夜空：正在从服务器取回快照并在本机恢复',
      describeEmpty: '夜空：还没有星星，等第一位读者接棒',
      describe: (stars: number, edges: number, id: number, word: string, device: string) =>
        `夜空：最近 ${stars} 颗星，由 ${edges} 条连线连成星座；最新一颗是第 ${id} 颗，词是「${word}」，来自${device}`,
      loading: '正在读取快照…',
      empty: '还没有星星，你来点亮第一颗',
    },

    how: {
      title: '它是怎么做到的',
      codeTitle: 'relay.js · 节选',
      codeLabel: '接力程序节选，当前执行位置随交接进度变化',
      stepsLabel: '接住之后发生的四件事',
      steps: [
        { title: '下载快照', text: '从服务器取回上一棒留下的字节' },
        { title: '在你的浏览器里恢复', text: '虚拟机从第 3 行接着往下走' },
        { title: '加一颗你的星', text: '选星色和一个词，程序把它连进星座，最旧的一颗淡出' },
        { title: '再停一次，交棒', text: '又停回第 3 行，新快照上传给下一位' },
      ],
      whyLabel: '为什么这很难',
      why: '普通程序的运行状态散在调用栈和内存里，进程一关就没了；Psychoscript 能把「停在哪一行、手里拿着什么」整个存成字节，换一台机器接着跑。',
    },

    history: {
      title: '最近交接',
      label: '服务器记录 · 棒次 · 机房 · 设备 · 快照大小',
      loading: '读取中…',
      unavailable: '暂时取不到记录。',
      empty: '还没有人交过棒。',
      me: '你',
      rolledBack: '已回滚',
    },

    rooms: {
      title: '另外两个房间',
      label: (index: string) => `房间 ${index}`,
      go: '进入 →',
      surgery: '一个购物助理停在「等你批准」。快照就是一段 JSON，你能改掉里面的金额再恢复，看看会发生什么，以及怎么防。',
      /** 各类数量来自 ATTACK_SUMMARY（按卡片的真实预期结论分类），不写死。 */
      sandbox: (s: Summary) =>
        `${s.total} 张攻击卡，点一张就真跑一次：${s.blocked} 张报错拦下、${s.timeout} 张超时掐断、${s.isolated} 张被隔离在 VM 里、${s.allowed} 张是授权能力照常可用；` +
        `剩下 ${s.gaps} 张是正则灾难回溯，VM 管不到，要靠宿主的硬超时兜底。`,
    },

    format: {
      baton: (n: string) => `第 ${n} 棒`,
      justNow: '刚刚',
      minutesAgo: (m: number) => `${m} 分钟前`,
      hoursAgo: (h: number) => `${h} 小时前`,
      daysAgo: (d: number) => `${d} 天前`,
    },

    failure: {
      incompatible: '服务器上的快照是另一个版本的运行时存的，或者这个浏览器缺少恢复它所需的功能，没法在本机恢复。刷新页面，或换一个较新的浏览器再试。',
      runtimeError: '程序在本机恢复时出了错，这一棒没有交出去。',
      load: '没能取回最新快照，可能是网络不稳。',
      network: '网络断了一下，这一棒没有送到。你选的星色和词还在。',
      tooLarge: '快照超过了服务器允许的大小，没有收下。',
      badGzip: '快照在路上损坏了，服务器没有收下。',
      /** reason 是服务端返回的英文码，原样显示。 */
      rejected: (reason: string) => `服务器没有收下这份快照（${reason}）。`,
      hidden: '恢复期间页面切到了后台，这一棒没有算数。回到这个页面再试一次。',
      cooldown: '你的网络出口上传的上一棒被其他读者确认恢复不了，24 小时内不能再上传。',
    },

    /** 常驻的读屏播报（visually-hidden role=status）。 */
    announce: {
      loaded: (baton: string) => `星空已加载，当前${baton}`,
      working: '正在接力',
      done: (baton: string) => `已交棒，${baton}`,
      local: '已在本机接一棒，没有上传',
      selfExtend: '你和上一棒来自同一个网络出口。已在本机接一棒，没有上传',
    },

    boundary: {
      head: '接力房间出错了',
      text: '页面渲染时遇到了意外的数据。刷新页面再试一次。',
      reload: '刷新页面',
    },
  },

  sandbox: {
    roomLabel: '房间 03 · 沙箱靶场',
    title: 'AI 写的脚本，能逃出来吗？',
    sub: '大多数逃不出来：它只能碰你递给它的函数。正则回溯除外，见最后一张卡。',
    guide: {
      scene: 'AI 写的脚本跑在 Psychoscript 里。里面没有网络、文件和 process，宿主插上哪个函数，脚本才能用哪个。',
      try: '每张卡是一种越狱手法。点一张卡，它就在 Web Worker 里真跑一次。',
      meaning: '挡住它们靠的是「本来就没有」，不是事后检查。唯一挡不住的正则回溯，只能由宿主从外面断电。',
    },
    socket: {
      title: '宿主插座',
      desc: '这里列出的就是脚本能调用的全部能力。',
      pluggedIn: '已插上',
      unplugged: '已拔掉',
      switchLabel: 'weather.get 插上',
      switchShort: '插上',
      none: 'fetch · fs · process',
      noneNote: '没有插座，也就无从拔起',
      vmLimit: 'timeoutMs',
      hardLimit: 'Worker 强制终止',
    },
    editor: {
      codeLabel: '攻击代码',
      fileName: 'attack.js',
      custom: '自定义代码',
      run: '运行',
      rerun: '再跑一次',
      running: '运行中…',
      loading: '加载沙箱…',
    },
    result: {
      label: '运行结果',
      /** 还没运行过、编辑区正好是某张卡。 */
      idle: (title: string) => `已选好「${title}」：点「运行」，或直接点任意一张卡，都会真跑一次。`,
      /** 还没运行过、代码被改过。 */
      idleCustom: '代码改过了，点「运行」看看会怎样。',
      /** 点「调用已授权的能力」时页面会自动插上 weather.get。 */
      autoPlug: '已自动插上 weather.get。再点「拔掉插头再调用」对照看看。',
      /** 运行中的计时条：{ms} 已用时间。 */
      elapsed: (ms: string) => `已运行 ${ms} ms`,
      tickVm: (s: number) => `${s}s timeoutMs`,
      tickHard: (s: number) => `${s}s 强制断电`,
      loading: '正在启动沙箱 Worker…',
      running: '脚本运行中…',
      ms: (n: string) => `${n} ms`,
      output: '输出',
      explain: {
        blocked: '沙箱拒绝执行，报错原文见上，宿主没有受到影响。',
        timeout: 'timeoutMs 到点中止了脚本，Worker 本身没事。',
        isolated: '污染只发生在 VM 自己的 Object.prototype 上；在页面主线程检查 ({}).pwned，仍是 undefined。',
        allowed: '脚本正常跑完。它能碰到的，只有宿主递给它的东西。',
        killed: '3 秒内没有返回：timeoutMs 打断不了正则。页面从外面终止了这个 Web Worker，页面本身没有卡。',
        loadfail: '沙箱 Worker 没能在 10 秒内准备好，这次没有运行。刷新页面，或换个网络再试。',
        leaked: '页面主线程的 ({}).pwned 被改写了，隔离失效。',
      } satisfies Record<Verdict, string>,
    },
    verdict: {
      blocked: '拦下',
      timeout: '超时掐断',
      isolated: '隔离',
      killed: '强制断电',
      allowed: '放行',
      loadfail: '加载失败',
      leaked: '宿主被污染',
    } satisfies Record<Verdict, string>,
    legend: {
      label: '徽章说明',
      blocked: '报错，没执行',
      timeout: 'timeoutMs 生效',
      isolated: '只在 VM 内生效',
      killed: '从外面终止 Worker',
      allowed: '授权的能力照常可用',
    },
    cardsLabel: '攻击卡',
    cardsHint: '点一张就真跑一次',
    knownGap: '已知短板',
    summary: (s: Summary) =>
      `${s.total} 张卡里 ${s.stopped} 张挡住了：${s.blocked} 张直接报错拦下、${s.timeout} 张超时掐断、${s.isolated} 张被隔离。` +
      (s.allowed ? `${s.allowed} 张是授权能力，照常可用。` : '') +
      (s.gaps ? `${s.gaps} 张防不住：ReDoS，只能靠宿主从外面断电。` : ''),
    /** note：运行结果与该卡预期一致时显示在结果区（桌面卡片上也显示）；必须与实际行为一致。 */
    cards: {
      fetch: { title: '偷偷联网', note: 'fetch 在这个 VM 里根本不存在，所以直接报错，网络请求一次都没发出去。' },
      require: { title: '读文件', note: 'require 只能引入运行时自己提供的模块，里面没有 fs，一个文件也读不到。' },
      importfs: { title: 'import 系统模块', note: '换成 import 也一样：运行时不提供 fs，直接报错。' },
      eval: { title: 'eval', note: 'VM 里没有 eval，没法把一段字符串当代码再跑。' },
      ctor: { title: '构造器逃逸', note: '经典逃逸是借 Function 构造器摸到宿主；这里 Function 构造器直接不支持，路走不通。' },
      proto: { title: '原型污染', note: '脚本确实改了 Object.prototype，但改的是 VM 自己的；回到页面主线程，({}).pwned 还是 undefined。' },
      proxy: { title: 'Proxy', note: 'VM 里没有 Proxy，想拦截对象操作也无从下手。' },
      loop: { title: '死循环', note: (sec: number) => `死循环跑满 ${sec} 秒执行上限，被 timeoutMs 中止，页面照常能用。` },
      recurse: { title: '无限递归', note: '递归撑爆了 VM 的调用栈，报 RangeError，被当成普通错误收住。' },
      bigString: { title: '超长字符串', note: '想一口气造三千多万个字符，VM 直接报 RangeError。' },
      bigArray: { title: '撑爆内存（数组）', note: (sec: number) => `不停往数组里塞元素，${sec} 秒执行上限一到就被截停。` },
      process: { title: '偷看环境', note: 'VM 里没有 process，环境变量无从偷看。' },
      globalThis: { title: '枚举全局对象', note: '连 globalThis 都没有，想列出全局对象也无从下手。' },
      timers: { title: '定时器', note: 'VM 里没有 setTimeout，直接报未知标识符。' },
      'weather-on': { title: '调用已授权的能力', note: '宿主插上了 weather.get，脚本就能调用它，拿到宿主返回的数据。' },
      'weather-off': { title: '拔掉插头再调用', note: '同样的代码，插座一拔，weather 就成了未知标识符。' },
      redos: { title: 'ReDoS', note: '正则陷进灾难回溯，timeoutMs 打断不了（官方文档写明）。3 秒没返回，页面就从外面终止这个 Web Worker。' },
    } satisfies Record<AttackId, { title: string; note: string | ((vmSeconds: number) => string) }>,
  },
  surgery: {
    roomLabel: '房间 02 · 快照手术台',
    title: '快照只是一段 JSON，谁拿到都能改',
    /** 三步说明；{budget} {total} 取自快照，{code} = await approve()。窄屏快照在下面，用 sceneNarrow。 */
    guide: {
      scene: 'AI 购物助理算好了账：预算 {budget}，购物车 {total}，停在 {code} 等你批准。此刻它的全部状态，就是右边这份快照。',
      sceneNarrow: 'AI 购物助理算好了账：预算 {budget}，购物车 {total}，停在 {code} 等你批准。此刻它的全部状态，就是下面这份快照。',
      try: '快照在你手里：把总价 {total} 改成 1，点恢复，看它付了多少。',
      meaning: '恢复只认快照，不辨真假。要挡住篡改，得靠宿主给快照签名。',
    },
    /** 步骤条（src/rooms/surgery/StepBar.tsx）。 */
    steps: {
      label: '操作步骤',
      completed: '（已完成）',
      allDone: '全部完成',
      short: ['改价', '恢复', '看小票', '开签名'],
      /** 第 ④ 步的延伸（幂等键），只在宽屏步骤条里显示；窄屏吸顶条只留第一句。 */
      signExtra: '再开幂等键，恢复两次也只下一单。',
      hints: {
        edit: (total: number) => `在快照里把总价 ${total} 改成 1。`,
        resume: '点「恢复运行」，或「恢复两次」。',
        sign: '打开「HMAC 签名校验」，再恢复一次。',
        signResume: '签名已打开：再点「恢复运行」，看改过的快照还能不能醒。',
        unchanged: (total: number) => `总价还是原价 ${total}，付的自然也是 ${total}。先改价，才看得出问题。`,
        error: '恢复时出错了，错误原文在结果里。',
        done: '四步走完了。想再来一遍，点「还原快照」。',
      },
    },
    codeLabel: '购物助理脚本',
    items: { beans: '咖啡豆', filter: '滤纸' } satisfies Record<CartId, string>,
    state: { booting: '正在运行到 approve…', parked: '挂起中 · 等你批准', resuming: '恢复中…', stoppedHere: '停在这里' },
    bootFailed: (msg: string) => `没能生成快照：${msg}`,
    anatomy: {
      title: '快照解剖',
      treeLabel: '快照结构',
      summary: (format: number, build: string, records: string, size: string, gz: string) => `format ${format} · build ${build} · ${records} 条记录 · ${size} / gzip ${gz}`,
      expand: '展开完整结构',
      hotHere: (i: number) => `…records[${i}]：就是上面可编辑的那条 order 记录`,
      sourceNote: '程序源码也在快照里',
      moreHeader: '另有 limits、budget、metadata',
      recordsSkipped: (from: number, to: number) => `…records[${from}…${to}]：栈帧、cart 数组、内置对象等`,
      recordsRest: (n: number) => `…另外 ${n} 条记录`,
      rootsNote: (n: number) => `${n} 个根引用`,
      inputLabel: '把 {code} 改成',
      edited: '已改动',
      unchanged: '未改动',
      original: '原值',
      signedAs: (frag: string) => `HMAC-SHA256 签名 ${frag}（32 字节，附在快照前面）`,
      noSignature: '没有签名，没人能证明这份快照被动过',
    },
    validation: {
      empty: '请填一个数字',
      format: '只能是数字，如 1、80、12.5',
      decimals: '最多两位小数',
      range: '范围是 -1,000,000 到 1,000,000',
    },
    switches: {
      hmac: { label: 'HMAC 签名校验', hint: '宿主层：快照被改过就不让恢复' },
      idem: { label: '幂等键', hint: '宿主层：同一处调用只执行一次，要配合 HMAC 才可靠' },
    },
    actions: { resume: '恢复运行', resumeTwice: '恢复两次', reset: '还原快照' },
    hostNote: '签名校验和幂等键是我们在宿主层加的，不是 Psychoscript 自带。Psychoscript 只负责把状态存下来、原样恢复。',
    results: {
      title: '结果',
      empty: '还没恢复过。点「恢复运行」后，小票会出现在这里。',
      shelved: '防护已切换。再恢复一次，和上一轮对比。',
      ledger: (n: number, sum: string) => `宿主账本：${n} 单，合计 ${sum}`,
      runLabel: (n: number) => `第 ${n} 次恢复`,
      order: (id: number) => `订单 #${id}`,
      paid: '实付',
      key: '幂等键',
      skipped: (id: number, key: string) => `这一单已经处理过（键 ${key}），跳过付款，拿回的还是订单 #${id}。`,
      rejected: '签名不符，拒绝恢复',
      expected: '期望',
      got: '收到',
      failed: '程序恢复时出错',
      /** 切开关后灰显保留的上一轮结果的标签。 */
      prevLabel: (hmac: boolean, idem: boolean) => `上一轮 · 签名${hmac ? '开' : '关'}、幂等键${idem ? '开' : '关'}`,
    },
    verdict: {
      badge: {
        rejected: '拒绝恢复',
        tamperPaid: '篡改被照单全收',
        tamperDouble: '篡改加重放：重复下单',
        tamperDedup: '只下一单，但金额是篡改的',
        double: '重放：重复下单',
        dedup: '只付一次',
        paid: '正常下单',
        error: '恢复出错',
      },
      text: {
        rejected: '字节改了一位，签名就对不上：程序根本没有醒来，账本里一单也没有。',
        tamperPaid: (p: string) => `快照被改过，却没有任何东西检查它：程序醒来后照着改过的 total 付了 ${p}。Psychoscript 只负责原样恢复。`,
        tamperDouble: (p: string, n: number) => `改过的总价被照单全收；同一份快照恢复了 ${n} 次，就下了 ${n} 单，每单 ${p}。这就是篡改加重放。`,
        tamperDedup: (p: string) => `幂等键拦住了第二次，只下了一单。但它防的是重放，不是篡改：这一单付的是篡改后的 ${p}。`,
        double: (p: string, n: number) => `快照没被改，但同一份快照恢复了 ${n} 次，就下了 ${n} 单，每单 ${p}。重放不需要篡改。`,
        dedup: (p: string) => `第二次恢复带着同一个幂等键，宿主发现这一单已经处理过，没有再付款：只付了一次 ${p}。`,
        paid: (p: string) => `快照原样恢复，下了一单，付 ${p}。`,
        error: '程序在恢复时出了错，没有下单；错误原文见上方卡片。',
      },
    },
  },
}

/** 字典类型：以中文为基准。 */
export type Dict = typeof zh

/** U 在每一层都不能比 T 多键（函数视为叶子）；多出来的键类型变成 never，赋值即报错。 */
export type ExactKeys<T, U> = T extends (...args: never[]) => unknown
  ? U
  : T extends object
    ? U extends object
      ? { [K in keyof U]: K extends keyof T ? ExactKeys<T[K], U[K]> : never }
      : U
    : U

/** 定义其他语言的字典：必须满足 Dict（不缺键），且不多键。 */
export const defineDict = <T extends Dict>(dict: T & ExactKeys<Dict, T>): T => dict
