package com.healthyagent.running.ui.web

import android.content.ContentResolver
import android.net.Uri
import android.provider.OpenableColumns
import android.util.Base64
import com.healthyagent.running.agent.cloud.CloudAgentService
import com.healthyagent.running.agent.cloud.CloudTaskFailure
import com.healthyagent.running.agent.cloud.CloudTaskDiagnostics
import com.healthyagent.running.bridge.BridgeErrorCode
import com.healthyagent.running.coordinator.CommandOutcome
import kotlinx.coroutines.*
import kotlinx.serialization.json.*
import java.io.ByteArrayOutputStream
import java.util.UUID

private const val LIMIT = 4194304

class ChatAttachment(
    private val resolver: ContentResolver,
    private val cloud: CloudAgentService,
    private val active: () -> Boolean,
    private val pick: suspend () -> Uri?,
) {
    private var token: String? = null
    private var send: (suspend (String) -> String)? = null
    fun reset() { token = null; send = null }

    suspend fun handle(name: String, body: JsonObject): CommandOutcome {
        try {
            require(active())
            if (name == "attachment.pick") {
                reset()
                val key = UUID.randomUUID().toString()
                token = key
                val identity = cloud.attachmentIdentity()
                val uri = pick() ?: return CommandOutcome.AcceptedWithData(buildJsonObject {})
                require(uri.scheme == "content")
                val (filename, size) = withContext(Dispatchers.IO) {
                    resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use {
                        val sizeColumn = it.getColumnIndexOrThrow(OpenableColumns.SIZE)
                        require(it.moveToFirst() && !it.isNull(sizeColumn))
                        it.getString(it.getColumnIndexOrThrow(OpenableColumns.DISPLAY_NAME)) to it.getLong(sizeColumn)
                    } ?: error("文件不可读")
                }
                val ext = filename.substringAfterLast('.', "").lowercase()
                require(size in 1L..LIMIT.toLong() && filename.length <= 255 &&
                    ext in setOf("pdf","docx","txt","md","markdown","png","jpg","jpeg","webp"))
                require(active() && token == key)
                send = { question ->
                    val owner = identity ?: throw CloudTaskFailure("credential_unavailable")
                    val payload = withContext(Dispatchers.IO) {
                        val out = ByteArrayOutputStream(size.toInt())
                        requireNotNull(resolver.openInputStream(uri)).use { input ->
                            val buffer = ByteArray(16384)
                            while (true) {
                                ensureActive()
                                val n = input.read(buffer)
                                if (n < 0) break
                                require(out.size() + n <= size)
                                out.write(buffer, 0, n)
                            }
                        }
                        require(out.size().toLong() == size)
                        buildJsonObject {
                            put("approved", true); put("question", question); put("extension", ext)
                            put("content", Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP))
                        }.toString()
                    }
                    require(active() && key == token)
                    cloud.askAttachment(owner, payload, filename, question)
                }
                return CommandOutcome.AcceptedWithData(buildJsonObject {
                    put("token", key); put("filename", filename); put("size", size)
                    put("origin", identity?.origin ?: "")
                })
            }
            val key = body.getValue("token").jsonPrimitive.content
            require(key == token)
            if (name == "attachment.discard") {
                reset()
                return CommandOutcome.AcceptedWithData(buildJsonObject {})
            }
            val action = requireNotNull(send)
            send = null
            val answer = action(body.getValue("question").jsonPrimitive.content)
            require(active() && token == key)
            return CommandOutcome.AcceptedWithData(buildJsonObject { put("answer", answer) })
        } catch (e: CancellationException) { throw e }
        catch (error: Exception) {
            val message = when {
                name == "attachment.pick" -> "文件不可读、格式不支持或超过 4 MiB"
                error is CloudTaskFailure -> when (error.code) {
                    "unavailable" -> "云端附件服务未配置或处理失败。"
                    "not_found" -> "云端没有此附件接口，请检查服务版本。"
                    else -> CloudTaskDiagnostics.reason(error.code)
                }
                error is SecurityException -> "文件读取权限已失效，请重新选择。"
                error is java.io.IOException -> "无法读取附件，请检查文件是否仍可用。"
                else -> "附件或当前会话已变化，请重新选择。"
            }
            return CommandOutcome.Rejected(BridgeErrorCode.RESOURCE_UNAVAILABLE, message)
        }
    }
}
