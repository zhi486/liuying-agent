# 附件接口

在聊天输入区点回形针选择单个文件，输入问题并发送后，还需确认上传。成功后在本机会话保存文件名、问题、回答和时间，不保存原件。无当前会话时创建新会话。附件与普通消息混排，显示最近 10 轮，删除会话时一并删除。附件回答按 Markdown 显示，不执行 HTML，不加载外部图片。附件内容不自动加入后续模型上下文或摘要，不自动重试，费用尚未计入聊天用量。

设备通过原有 Bearer 凭据调用 `POST /v1/agent/attachments`。JSON 包含 `approved: true`、`question`（1 至 2000 字符）、`extension`（小写，去掉点）和 `content`（标准 Base64 原始字节，无换行）。单文件限 4 MiB。支持 pdf、docx、md、markdown、txt、jpg、jpeg、png、webp。文本采用 UTF-8。

优先使用私有服务绑定 ATTACHMENT_PROVIDER。未绑定时，正式环境通过 ATTACHMENT_BACKEND=deepseek 和服务端 DEEPSEEK_API_KEY 使用 deepseek-flash。两种方式都未配置时返回 503。适配器接收 POST https://attachment.internal/v1/read，仅传 question、extension、content，不含设备凭据和原文件名。回答限 5000 字符，超时信号为 30 秒。

网关只初筛文件，不持久化原件。图片以内联数据发送，文本解码为 UTF-8。PDF、DOCX 临时上传至 DeepSeek，设置一小时过期，取得有效文件编号后无论成功或失败均请求删除。网络中断或供应商异常可能导致删除未完成，过期和留存以供应商实际处理为准。模型和解析可能产生费用。
