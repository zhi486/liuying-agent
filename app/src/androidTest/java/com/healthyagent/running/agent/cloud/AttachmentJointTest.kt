package com.healthyagent.running.agent.cloud

import android.content.ContentValues
import android.graphics.Bitmap
import android.os.Build
import android.provider.MediaStore
import android.util.Base64
import androidx.room.Room
import androidx.test.platform.app.InstrumentationRegistry
import com.healthyagent.running.agent.local.AgentDatabase
import com.healthyagent.running.coordinator.CommandOutcome
import com.healthyagent.running.ui.web.ChatAttachment
import kotlinx.coroutines.*
import kotlinx.serialization.json.*
import okhttp3.*
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.ResponseBody.Companion.toResponseBody
import okio.Buffer
import org.junit.Test
import java.io.ByteArrayOutputStream

class AttachmentJointTest {
    @Test fun syntheticPngOnly() = runBlocking {
        check(Build.HARDWARE in setOf("ranchu", "goldfish"))
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val resolver = context.contentResolver
        val bytes = ByteArrayOutputStream().apply {
            Bitmap.createBitmap(64, 64, Bitmap.Config.ARGB_8888).compress(Bitmap.CompressFormat.PNG, 100, this)
        }.toByteArray()
        val identity = CloudTaskIdentity("https://fixture.invalid", "owner", "device", "fixture")
        var calls = 0
        // 应用拦截器直接返回合成响应，不调用网络。
        val mock = OkHttpClient.Builder().addInterceptor { chain ->
            val req = chain.request()
            calls++
            check(req.url.encodedPath == "/v1/agent/attachments")
            val data = Json.parseToJsonElement(Buffer().apply { req.body!!.writeTo(this) }.readUtf8()).jsonObject
            check(data["approved"] == JsonPrimitive(true))
            check(data["content"] == JsonPrimitive(Base64.encodeToString(bytes, Base64.NO_WRAP)))
            val response = if (calls == 1) """{"answer":"**合成回答**"}""" else """{"error":"unavailable"}"""
            Response.Builder().request(req).protocol(Protocol.HTTP_1_1).code(if (calls == 1) 200 else 503).message("mock")
                .body(response.toResponseBody("application/json".toMediaType())).build()
        }.build()
        val api = CloudTaskHttpClient(identity.origin, CloudCredentialSource { CloudDeviceBearer("lyd_" + "a".repeat(64)) }, mock, true)
        val name = "attachment-${java.util.UUID.randomUUID()}.db"
        fun open() = Room.databaseBuilder(context, AgentDatabase::class.java, name).build()
        var db = open()
        val host = CloudAgentService(db, { identity }, { api }, this)
        val uri = requireNotNull(resolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, ContentValues().apply {
            put(MediaStore.Images.Media.DISPLAY_NAME, "liuying-fixture.png")
            put(MediaStore.Images.Media.MIME_TYPE, "image/png")
        }))
        try {
            requireNotNull(resolver.openOutputStream(uri)).use { it.write(bytes) }
            resolver.update(uri, ContentValues().apply { put(MediaStore.Images.Media.IS_PENDING, 0) }, null, null)
            resolver.query(uri, arrayOf("_display_name", "_size"), null, null, null)!!.use {
                check(it.moveToFirst() && it.getLong(it.getColumnIndexOrThrow("_size")) == bytes.size.toLong()) {
                    "合成图片元数据尚未就绪"
                }
            }
            val handler = ChatAttachment(resolver, host, { true }) { uri }
            val picked = handler.handle("attachment.pick", buildJsonObject {})
            check(picked is CommandOutcome.AcceptedWithData) { picked.toString() }
            val ask = buildJsonObject {
                put("token", picked.data.getValue("token")); put("question", "识别图片"); put("approved", true)
            }
            val reply = handler.handle("attachment.ask", ask)
            check(reply is CommandOutcome.AcceptedWithData && reply.data["answer"] == JsonPrimitive("**合成回答**")) { reply.toString() }
            check(handler.handle("attachment.ask", ask) is CommandOutcome.Rejected)
            check(calls == 1)
            val id = db.conversationDao().list(identity).single { it.selected }.id
            suspend fun rejected() {
                val next = handler.handle("attachment.pick", buildJsonObject {}) as CommandOutcome.AcceptedWithData
                val request = JsonObject(ask + ("token" to next.data.getValue("token")))
                check(handler.handle("attachment.ask", request) is CommandOutcome.Rejected)
            }
            rejected()
            check(calls == 2 && db.conversationDao().attachments(id).size == 1)
            db.conversationLifecycleDao().archive(identity, id, true, System.currentTimeMillis())
            db.conversationDao().select(identity, id)
            rejected()
            check(calls == 2)
            db.conversationLifecycleDao().archive(identity, id, false, System.currentTimeMillis())
            db.close()
            db = open()
            val restored = CloudAgentService(db, { identity }, { api }, this)
            suspend fun items() = (restored.handle("cloud.list", buildJsonObject {}) as CommandOutcome.AcceptedWithData)
                .data.getValue("items").jsonArray
            val row = items().single().jsonObject
            check(row["attachmentName"] == picked.data["filename"] && row["prompt"] == ask["question"])
            check(row["answer"] == reply.data["answer"] && !row.containsKey("content"))
            db.conversationDao().create(identity, System.currentTimeMillis())
            check(items().isEmpty())
            db.conversationDao().select(identity, id)
            check(items().single() == row)
            db.conversationLifecycleDao().delete(identity, id, System.currentTimeMillis())
            check(db.conversationDao().attachments(id).isEmpty())
        } finally {
            resolver.delete(uri, null, null)
            db.close()
            context.deleteDatabase(name)
        }
    }
}
