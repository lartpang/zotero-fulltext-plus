## Fulltext Plus（简体中文）。两个语言文件的消息 ID 必须一致。

## 菜单

fulltext-plus-menu-root =
    .label = Fulltext Plus
fulltext-plus-menu-find =
    .label = 查找全文（增强）
fulltext-plus-menu-replace-official =
    .label = 添加官方版本（只新增）
fulltext-plus-menu-check-metadata =
    .label = 检查引用信息…
fulltext-plus-menu-find-collection =
    .label = 为此分类查找全文
fulltext-plus-menu-find-collection-recursive =
    .label = 为此分类及所有子分类查找全文
fulltext-plus-menu-check-metadata-collection =
    .label = 检查此分类的引用信息…
fulltext-plus-menu-check-metadata-collection-recursive =
    .label = 检查此分类及所有子分类的引用信息…
fulltext-plus-menu-folder-collection =
    .label = 从文件夹挂载 PDF 到此分类…
fulltext-plus-menu-folder-collection-recursive =
    .label = 从文件夹挂载 PDF 到此分类及所有子分类…
fulltext-plus-menu-folder =
    .label = 从文件夹挂载 PDF…
fulltext-plus-menu-show-last =
    .label = 显示上次查找全文结果
fulltext-plus-menu-cancel =
    .label = 取消正在运行的任务
fulltext-plus-menu-settings =
    .label = 设置…

## 撤销历史

fulltext-plus-undo-metadata = Fulltext Plus：修正引用信息

## 提示与消息

fulltext-plus-notify-title = Fulltext Plus
fulltext-plus-notify-find-done = 已为 { $total } 个条目中的 { $success } 个找到并挂载全文。
fulltext-plus-notify-folder-empty = 所选文件夹中没有 PDF 文件。
fulltext-plus-notify-no-last-result = 没有可显示的上次查找全文结果。
fulltext-plus-notify-nothing-running = 当前没有正在运行的任务。
fulltext-plus-notify-cancelled = 已取消 { $count } 个正在运行的任务。
fulltext-plus-notify-error = 出错了：{ $error }
fulltext-plus-msg-already-has-fulltext = 该条目已有全文附件，未添加新文件。
fulltext-plus-msg-nothing-to-attach = 该条目没有可挂载的被拒绝 PDF。
fulltext-plus-msg-attached-manually = 标题不符，已手动确认挂载。
fulltext-plus-msg-suggestions = { $count ->
        [0] 无建议
       *[other] { $count } 条建议
    }

## 批处理窗口

fulltext-plus-batch-window =
    .title = Fulltext Plus：查找全文
fulltext-plus-batch-title-find = 正在为 { $count } 个条目查找全文
fulltext-plus-batch-title-replace = 正在为 { $count } 个条目添加官方版本
fulltext-plus-batch-live-running = 已完成 { $finished } / { $total } · 运行中 { $running } · 排队中 { $queued }
fulltext-plus-batch-live-cancelled = 已取消 · 取消前完成 { $finished } / { $total }
fulltext-plus-batch-live-done = 已结束 · 完成 { $finished } / { $total }
fulltext-plus-batch-filter-label = 显示：
fulltext-plus-batch-all = 全部
fulltext-plus-batch-col-title = 条目
fulltext-plus-batch-col-status = 状态
fulltext-plus-batch-col-source = 来源 / 主机
fulltext-plus-batch-col-score = 标题匹配
fulltext-plus-batch-col-time = 耗时
fulltext-plus-batch-retry = 重试超时和失败项
fulltext-plus-batch-open-landing = 打开落地页
fulltext-plus-batch-attach-anyway = 仍然挂载…
fulltext-plus-batch-copy-tsv = 复制清单（TSV）
fulltext-plus-batch-confirm-attach = 这个 PDF 的首页标题与条目标题不符。仍要挂载吗？文件可能属于另一篇论文。
fulltext-plus-batch-detail-message = 说明
fulltext-plus-batch-detail-links = 手动下载链接
fulltext-plus-batch-detail-attempts = 尝试记录
fulltext-plus-batch-detail-no-attempts = 该条目没有尝试任何候选。

fulltext-plus-status-queued = 排队中
fulltext-plus-status-running = 运行中
fulltext-plus-status-success = 已挂载
fulltext-plus-status-checked = 完成
fulltext-plus-status-none = 无可用
fulltext-plus-status-timeout = 超时
fulltext-plus-status-needs-manual = 需手动下载
fulltext-plus-status-mismatch = 标题不符
fulltext-plus-status-failed = 失败
fulltext-plus-status-skipped = 已跳过
fulltext-plus-status-cancelled = 已取消

fulltext-plus-outcome-accepted = 已接受
fulltext-plus-outcome-not-pdf = 不是 PDF
fulltext-plus-outcome-no-pdf-on-page = 页面上没有 PDF 链接
fulltext-plus-outcome-challenge = 人机验证
fulltext-plus-outcome-title-mismatch = 标题不符
fulltext-plus-outcome-title-uncertain = 标题不确定
fulltext-plus-outcome-validation-failed = 无法校验
fulltext-plus-outcome-timeout = 超时
fulltext-plus-outcome-http-error = HTTP 错误
fulltext-plus-outcome-network-error = 网络错误
fulltext-plus-outcome-too-large = 文件过大
fulltext-plus-outcome-duplicate = 地址重复
fulltext-plus-outcome-cancelled = 已取消

## 来源（设置面板也使用）

fulltext-plus-source-acl = ACL Anthology（按编号）
fulltext-plus-source-arxiv = arXiv
fulltext-plus-source-native-doi = Zotero：DOI 页面
fulltext-plus-source-doi-landing = DOI 落地页（PDF 链接）
fulltext-plus-source-native-url = Zotero：URL 字段
fulltext-plus-source-openalex = OpenAlex
fulltext-plus-source-unpaywall = Unpaywall
fulltext-plus-source-native-oa = Zotero：开放获取服务
fulltext-plus-source-native-custom = Zotero：自定义 resolver
fulltext-plus-source-acl-title = ACL Anthology（按标题）
fulltext-plus-pref-drag-handle = 拖动调整顺序（也可聚焦后按 Alt+↑/↓）
fulltext-plus-source-desc-acl = 条目有 ACL DOI（10.18653）或 aclanthology.org 链接时，直接取官方 PDF。
fulltext-plus-source-desc-arxiv = 条目带 arXiv 编号时，直接从 arxiv.org 取 PDF；正式发表的论文会把它排在官方版本之后。
fulltext-plus-source-desc-native-doi = Zotero 自带：打开 DOI 指向的出版社页面，用翻译器找 PDF。
fulltext-plus-source-desc-doi-landing = 读取 DOI 落地页里的 citation_pdf_url 等 PDF 链接。
fulltext-plus-source-desc-native-url = Zotero 自带：打开条目 URL 字段指向的页面找 PDF。
fulltext-plus-source-desc-openalex = 查询 OpenAlex 记录的开放获取版本（含机构仓库）。
fulltext-plus-source-desc-unpaywall = 查询 Unpaywall 的开放获取版本；需要在下面填写联系邮箱。
fulltext-plus-source-desc-native-oa = Zotero 自带：Zotero 的开放获取查询服务。
fulltext-plus-source-desc-native-custom = Zotero 自带：你在 extensions.zotero.findPDFs.resolvers 里配置的自定义来源。
fulltext-plus-source-desc-acl-title = 没有 ACL 编号时，按标题在 ACL Anthology 里检索。
fulltext-plus-source-page-meta = 页面元数据
fulltext-plus-source-page-translator = Zotero 翻译器

## 引用信息审阅窗口

fulltext-plus-review-window =
    .title = Fulltext Plus：审阅引用信息
fulltext-plus-review-heading = 引用信息修正建议
fulltext-plus-review-summary = 共 { $total } 条建议，其中 { $actionable } 条可自动应用，已勾选 { $selected } 条。点击“应用所选”之前不会修改任何条目。
fulltext-plus-review-col-severity = 级别
fulltext-plus-review-col-summary = 建议
fulltext-plus-review-col-confidence = 置信度
fulltext-plus-review-severity-error = 错误
fulltext-plus-review-severity-warning = 警告
fulltext-plus-review-severity-info = 提示
fulltext-plus-review-select-defaults = 勾选推荐项
fulltext-plus-review-select-none = 全部取消
fulltext-plus-review-apply = 应用所选
fulltext-plus-review-close = 关闭
fulltext-plus-review-report-only = 这条只作报告，没有可自动应用的修正。
fulltext-plus-review-no-diff = 没有字段变化。
fulltext-plus-review-diff-field = 字段
fulltext-plus-review-diff-current = 当前值
fulltext-plus-review-diff-suggested = 建议值
fulltext-plus-review-diff-type = 条目类型
fulltext-plus-review-diff-extra = Extra（追加）
fulltext-plus-review-evidence = 证据
fulltext-plus-review-reveal-tip = 点击在 Zotero 主窗口中定位这篇文献
fulltext-plus-review-copy = 复制详情
fulltext-plus-review-state-partial = 部分应用
fulltext-plus-review-state-skipped = 已跳过（冲突）
fulltext-plus-review-read-only-library = 只读群组库，不能修改引用信息。
fulltext-plus-review-read-only-tag = 只读库
fulltext-plus-review-conflict-tip = 未应用：{ $field } 保留了建议“{ $kept }”给出的“{ $keptValue }”，没有写入“{ $droppedValue }”。
fulltext-plus-review-conflict-tip-invalid = 未应用：{ $field } 不属于最终的条目类型，“{ $droppedValue }”没有写入。
fulltext-plus-review-result = 已应用到 { $ok } 个条目，{ $failed } 个条目被跳过或失败。可在 Zotero 中用“撤销”还原。
fulltext-plus-review-net-ask-title = 联网检查，还是仅离线检查？
fulltext-plus-review-net-ask-desc = 联网检查会把下列内容发送给公共服务。目前还没有发送任何内容。
fulltext-plus-review-net-crossref = Crossref：标题、第一作者的姓
fulltext-plus-review-net-openalex = OpenAlex：标题
fulltext-plus-review-net-doi = doi.org：DOI
fulltext-plus-review-net-arxiv = arXiv：arXiv 编号
fulltext-plus-review-net-contact = 如果你在设置里填写了联系邮箱，它会发给 Crossref；没有填写 OpenAlex API key 时，也会发给 OpenAlex。仅离线检查不发送任何内容。
fulltext-plus-review-net-online = 联网检查
fulltext-plus-review-net-offline = 仅离线检查
fulltext-plus-review-net-remember = 记住我的选择
fulltext-plus-review-net-mode-online = 本次为联网检查。
fulltext-plus-review-net-mode-offline = 本次为仅离线检查。
fulltext-plus-review-net-change = 每次都询问
fulltext-plus-review-net-will-ask = 下次检查时，窗口会先询问。也可以在 Fulltext Plus 设置里修改。

## 文件夹匹配窗口

fulltext-plus-folder-pick-title = 选择存放 PDF 的文件夹
fulltext-plus-folder-window =
    .title = Fulltext Plus：从文件夹挂载 PDF
fulltext-plus-folder-heading = 把 PDF 文件匹配到条目
fulltext-plus-folder-summary = { $folder } 中共 { $files } 个文件，已勾选 { $selected } 个。文件会被复制进 Zotero，原文件保持不变。
fulltext-plus-folder-col-file = 文件
fulltext-plus-folder-col-status = 状态
fulltext-plus-folder-col-item = 条目 / 页码
fulltext-plus-folder-col-score = 得分
fulltext-plus-folder-col-method = 方法
fulltext-plus-folder-select-matched = 勾选可靠匹配
fulltext-plus-folder-select-none = 全部取消
fulltext-plus-folder-attach = 挂载所选
fulltext-plus-folder-close = 关闭
fulltext-plus-folder-no-item = （不指定条目）
fulltext-plus-folder-read-only-tag = 只读库
fulltext-plus-folder-pages-to = 至
fulltext-plus-folder-volume-pages = 论文集整卷，共 { $pages } 页：每篇论文一行
fulltext-plus-fstatus-matched = 已匹配
fulltext-plus-fstatus-ambiguous = 有歧义
fulltext-plus-fstatus-unmatched = 未匹配
fulltext-plus-fstatus-item-has-pdf = 条目已有 PDF
fulltext-plus-fstatus-volume = 整卷文件
fulltext-plus-method-doi-in-text = 首页 DOI
fulltext-plus-method-arxiv-in-text = 首页 arXiv 编号
fulltext-plus-method-first-page-title = 首页标题
fulltext-plus-method-pdf-metadata-title = PDF 元数据标题
fulltext-plus-method-filename = 文件名
fulltext-plus-vmethod-pages-field = 页码字段
fulltext-plus-vmethod-next-title = 下一篇之前
fulltext-plus-vmethod-printed-page-numbers = 印刷页码
fulltext-plus-vmethod-fixed-cap = 页数上限（请核对范围）

## 设置面板

fulltext-plus-pref-sources-title = 来源
fulltext-plus-pref-sources-desc = 勾选要使用的来源，并用箭头调整顺序：候选条件相同时，列表中靠前的来源优先。官方出版版本始终优先。
fulltext-plus-pref-sources-reset =
    .label = 恢复默认顺序
fulltext-plus-pref-native-note = “Zotero：”开头的来源直接使用 Zotero 自己的 resolver，包括你在 extensions.zotero.findPDFs.resolvers 中配置的自定义 resolver。本插件只读取它们。
fulltext-plus-pref-use-translators =
    .label = 用 Zotero 翻译器在落地页上查找 PDF 链接
fulltext-plus-pref-limits-title = 并发与超时
fulltext-plus-pref-max-items = 同时处理的条目数
fulltext-plus-pref-max-requests = 在途请求总数（所有主机）
fulltext-plus-pref-per-host = 每个主机的在途请求数
fulltext-plus-pref-request-timeout = 请求超时（毫秒）
fulltext-plus-pref-download-timeout = PDF 下载超时（毫秒）
fulltext-plus-pref-item-timeout = 单个条目的总时限（毫秒）
fulltext-plus-pref-host-rules-reset =
    .label = 恢复默认频率
fulltext-plus-pref-validation-title = PDF 校验
fulltext-plus-pref-title-accept = 标题匹配达到此值时接受（%）
fulltext-plus-pref-title-reject = 标题匹配低于此值时拒绝（%）
fulltext-plus-pref-max-candidates = 每个条目最多尝试的候选数
fulltext-plus-pref-max-pdf = 可接受的 PDF 大小上限（MB）
fulltext-plus-pref-attachment-title = 新附件的标题
fulltext-plus-pref-allow-unverified =
    .label = 文本无法提取时仍然挂载 PDF（不做标题校验）
fulltext-plus-pref-contact-title = 联系方式
fulltext-plus-pref-contact-desc = 联系邮箱只会发送给以下服务：Unpaywall（必需，未填写时 Unpaywall 来源不可用）、Crossref（进入其 API 的礼貌池）、OpenAlex（仅在未填写 OpenAlex API key 时发送；填写 key 后只发送 key，不发送邮箱）。Crossref 和 OpenAlex 通过 User-Agent 请求头收到邮箱。Unpaywall 只接受放在请求地址里的邮箱。填写之前不会发送任何地址。如果打开了 Zotero 的调试输出，日志里会有 Unpaywall 请求地址中的邮箱、检索用的标题和下载地址。分享调试日志之前，请先删掉这些内容。
fulltext-plus-pref-contact-email = 联系邮箱
fulltext-plus-pref-unpaywall-missing = 填写联系邮箱之前，Unpaywall 来源处于关闭状态。
fulltext-plus-pref-unpaywall-ready = Unpaywall 可用。
fulltext-plus-pref-openalex-key = OpenAlex API key（可选）
fulltext-plus-pref-contact-local-only = 这些内容只保存在本机的 Zotero 偏好设置中。邮箱只会发送给上面列出的服务，OpenAlex API key 只会发送给 OpenAlex。Zotero 自己的调试输出会显示请求地址，其中可能有邮箱（Unpaywall）、检索标题和下载地址。分享调试日志之前，请先删掉这些内容。
fulltext-plus-pref-metadata-title = 引用信息检查
fulltext-plus-pref-network-mode = 开始检查时
fulltext-plus-pref-network-mode-ask = 先询问我
fulltext-plus-pref-network-mode-online = 联网检查
fulltext-plus-pref-network-mode-offline = 仅离线检查
fulltext-plus-pref-network-desc = 联网检查会把下列内容发送给公共服务：Crossref 收到标题和第一作者的姓，OpenAlex 收到标题，doi.org 收到 DOI，arXiv 收到 arXiv 编号。仅离线检查不发送任何内容。
fulltext-plus-pref-rules-desc = 勾选要运行的检查。离线检查不需要网络。
fulltext-plus-pref-folder-title = 文件夹匹配
fulltext-plus-pref-folder-recursive =
    .label = 包含子文件夹
fulltext-plus-pref-volume-pages = 页数不少于此值的 PDF 视为可能的论文集整卷
fulltext-plus-pref-debug-title = 诊断
fulltext-plus-pref-debug-log =
    .label = 把详细日志写入 Zotero 调试输出（网址只保留主机名）
fulltext-plus-pref-debug-note = Fulltext Plus 只记录每个请求的用途、主机名和状态。Zotero 自己的调试输出仍会列出完整的请求地址。分享调试日志之前，请先删掉邮箱、标题和下载地址。

fulltext-plus-rule-doi-format = DOI 字段格式错误
fulltext-plus-rule-missing-doi = 缺少 DOI
fulltext-plus-rule-doi-mismatch = DOI 指向另一部作品
fulltext-plus-rule-arxiv-preprint = arXiv 论文的条目类型不对
fulltext-plus-rule-proceedings-as-journal = 会议论文被存为期刊文章
fulltext-plus-rule-lrec-as-journal = LREC 论文被归到期刊名下
fulltext-plus-rule-working-notes = 工作笔记（CEUR-WS、CLEF）
fulltext-plus-rule-acl-published = 已发表的 ACL 论文被存为 document 或预印本
fulltext-plus-rule-dataset = 数据集被存为 document
fulltext-plus-rule-webpage = 模型卡或文档页面
fulltext-plus-rule-thesis = 学位论文被存为 document
fulltext-plus-rule-missing-venue = 缺少会议论文集名或期刊名
fulltext-plus-rule-published-version = 预印本已有正式发表版本

## 核心层产生的结果消息（src/core/types.mjs 的 MESSAGE_ID）

fulltext-plus-core-status-success = 已找到并校验通过的 PDF。
fulltext-plus-core-status-none = 没有找到可用的 PDF。
fulltext-plus-core-status-timeout = 查找超时。
fulltext-plus-core-status-needs-manual = 遇到人机验证，需要手动下载。
fulltext-plus-core-status-mismatch = 找到的 PDF 与条目标题不符。
fulltext-plus-core-status-failed = 请求或校验失败。
fulltext-plus-core-status-cancelled = 已取消。
fulltext-plus-core-skip-not-regular = 不是常规条目，已跳过。
fulltext-plus-core-skip-has-official = 已有官方版本。
fulltext-plus-core-skip-has-pdf = 条目已有 PDF。
fulltext-plus-core-skip-read-only-library = { $state ->
        [files-read-only] 这个群组库不允许添加或修改文件，不能挂载 PDF。
       *[read-only] 只读群组库：你没有修改这个群组库的权限，不能挂载 PDF。
    }
fulltext-plus-core-pdf-too-small = 文件过小，不是有效的 PDF。
fulltext-plus-core-not-pdf = 不是 PDF（内容类型：{ $contentType }）。
fulltext-plus-core-imported-unverified = PDF 校验不可用，已在未校验的情况下挂载。
fulltext-plus-core-scanned-no-text = 无法提取文字（可能是扫描版），不能核对标题。
fulltext-plus-core-import-failed = 已找到 PDF，但挂载失败：{ $error }

## 内嵌进度区（三个窗口共用）

fulltext-plus-progress-cancel = 取消
fulltext-plus-phase-evidence = 正在查询证据 { $done }/{ $total }
fulltext-plus-phase-evidence-followup = 正在查询补充证据 { $done }/{ $total }
fulltext-plus-phase-evaluating = 正在运行检查规则…
fulltext-plus-phase-reading = 正在读取 PDF { $done }/{ $total }
fulltext-plus-phase-attaching = 正在挂载 { $done }/{ $total }
fulltext-plus-summary-metadata = 已检查 { $items } 个条目，共 { $count } 条建议。
fulltext-plus-summary-metadata-cancelled = 已在 { $done }/{ $total } 次查询后取消。下面显示的是根据已取得的证据得出的 { $count } 条建议。
fulltext-plus-summary-folder-read = 已读取 { $files } 个 PDF 文件（{ $failed } 个读取失败）。
fulltext-plus-summary-folder-read-cancelled = 已在读取 { $done }/{ $total } 个文件后取消。下面匹配的是已读取的文件。
fulltext-plus-summary-folder-attach = 已挂载 { $ok } 个，{ $failed } 个失败。
fulltext-plus-summary-folder-attach-cancelled = 已取消：已挂载 { $ok } 个，{ $failed } 个失败，{ $remaining } 个未挂载。

## 手动下载

fulltext-plus-menu-manual-queue =
    .label = 手动下载队列…
fulltext-plus-tab-results = 结果
fulltext-plus-tab-manual = 手动下载
fulltext-plus-manual-title = Fulltext Plus：手动下载
fulltext-plus-manual-heading = 需要手动下载的条目
fulltext-plus-manual-intro = 打开落地页，在浏览器里下载 PDF；文件出现在下载文件夹后会自动挂载。也可以把 PDF 直接拖到某一行上。插件不会替你点击网页或下载文件。
fulltext-plus-manual-empty = 没有等待手动下载的条目。
fulltext-plus-manual-col-item = 条目
fulltext-plus-manual-col-landing = 落地页
fulltext-plus-manual-col-status = 状态
fulltext-plus-manual-col-actions = 操作
fulltext-plus-manual-open-next = 打开下 { $n } 个
fulltext-plus-manual-watching = 正在监视 { $dir }（{ $mode ->
        [ask] 挂载前先询问
       *[other] 高置信度时自动挂载
    }）。上次检查：{ $time }。已看到 { $seen } 个 PDF，其中候选 { $candidates } 个。
fulltext-plus-manual-starting = 正在开始监视下载文件夹…
fulltext-plus-manual-idle = 未在监视：没有等待中的条目。
fulltext-plus-manual-no-landing = 无链接
fulltext-plus-manual-status-waiting = 等待
fulltext-plus-manual-status-attached = 已挂载
fulltext-plus-manual-status-pending = 待确认
fulltext-plus-manual-status-skipped = 已跳过
fulltext-plus-manual-status-read-only = 只读库
fulltext-plus-manual-remove = 移除
fulltext-plus-manual-open = 打开
fulltext-plus-manual-skip = 标记为已处理/跳过
fulltext-plus-manual-restore = 恢复
fulltext-plus-manual-confirm = 挂载
fulltext-plus-manual-reject = 不是这个
fulltext-plus-manual-unclaimed-title = 未认领的文件
fulltext-plus-manual-assign = 指定条目
fulltext-plus-manual-dismiss = 忽略
fulltext-plus-manual-confirm-title = Fulltext Plus：挂载 PDF
fulltext-plus-manual-confirm-mismatch = 这个 PDF 的首页与条目标题不符（匹配度 { $score }%）。仍要挂载吗？
fulltext-plus-manual-confirm-unverifiable = 这个 PDF 的文字无法读取（可能是扫描版），无法与条目核对。仍要挂载吗？
fulltext-plus-manual-not-pdf = 这不是 PDF 文件。
fulltext-plus-manual-error = 无法挂载该文件：{ $error }
fulltext-plus-manual-no-match = 没有等待中的条目与该文件匹配。
fulltext-plus-manual-too-large = 文件过大，无法核对。
fulltext-plus-pref-manual-title = 手动下载
fulltext-plus-pref-manual-desc = 对需要手动下载的条目，插件可以从一个文件夹里认领你在浏览器中下载的 PDF。这个文件夹只读：文件只会被复制进 Zotero，不会被移动、改名或删除。
fulltext-plus-pref-manual-dir = 下载文件夹
fulltext-plus-pref-manual-browse =
    .label = 选择…
fulltext-plus-pref-manual-browse-title = 选择浏览器的下载文件夹
fulltext-plus-pref-manual-dir-note = 留空则使用用户主目录下的“下载”文件夹（Downloads）。
fulltext-plus-pref-manual-mode = 新出现的 PDF
fulltext-plus-pref-manual-mode-auto = 匹配可靠时自动挂载
fulltext-plus-pref-manual-mode-ask = 总是先询问
fulltext-plus-pref-manual-poll = 检查文件夹的间隔（毫秒）
fulltext-plus-pref-manual-batch = “打开下 N 个”的个数

## 访问频率（按来源和其他接口）

fulltext-plus-pref-rate-concurrent = 同时请求数
fulltext-plus-pref-rate-interval = 最小间隔（秒）
fulltext-plus-pref-rate-global = 使用全局设置（上面的“每个主机的在途请求数”）。
fulltext-plus-pref-rate-shared-acl = 与 ACL Anthology 共用。
fulltext-plus-pref-rate-arxiv-note = 同时适用于 export.arxiv.org（arXiv API），它的请求间隔始终不少于 3 秒。
fulltext-plus-pref-rate-host = 主机
fulltext-plus-pref-rate-delete = 删除
fulltext-plus-pref-rate-add = 添加主机
fulltext-plus-pref-rate-invalid-concurrent = 请输入 { $min } 到 { $max } 之间的整数。
fulltext-plus-pref-rate-invalid-interval = 请输入 { $min } 到 { $max } 秒之间的数（例如 0.5）。
fulltext-plus-pref-rate-invalid-host = 请输入主机名，例如 api.example.org（不要带 https:// 和路径）。
fulltext-plus-pref-rate-host-managed = 这个主机属于上面的某个来源，请在那一行修改。
fulltext-plus-pref-rate-host-exists = 这个主机已在列表中。
fulltext-plus-pref-other-hosts-title = 其他接口
fulltext-plus-pref-other-hosts-desc = 不属于上面任何来源的主机：Crossref、DBLP，以及你添加的主机。超出允许范围的值不会被保存。
fulltext-plus-pref-rate-advanced = 高级（JSON，只读）
fulltext-plus-manual-scan = 扫描下载文件夹
fulltext-plus-manual-scan-summary = 已扫描最近 { $days } 天内的 { $n } 个 PDF：已挂载 { $attached }，待确认 { $pending }，未认领 { $unclaimed }。
fulltext-plus-manual-error-permission = 无法读取 { $dir }：没有权限。在 macOS 上请到 系统设置 → 隐私与安全性 → 文件和文件夹 中允许 Zotero 访问。
fulltext-plus-manual-error-missing = 无法读取 { $dir }：文件夹不存在。请在插件设置里选择浏览器的下载文件夹。
fulltext-plus-manual-error-unreadable = 无法读取 { $dir }：{ $error }
fulltext-plus-pref-manual-scan-days = “扫描下载文件夹”覆盖最近的天数
