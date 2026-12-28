package com.healthyagent.running.agent.cloud

import android.os.Build
import androidx.room.Room
import androidx.room.withTransaction
import androidx.test.platform.app.InstrumentationRegistry
import com.healthyagent.running.agent.local.AgentDatabase
import kotlinx.coroutines.runBlocking
import org.junit.Test

class SelectedConversationTest {
    @Test fun compareSelectedConversation() = runBlocking {
        check(Build.HARDWARE in setOf("ranchu", "goldfish"))
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val db = Room.inMemoryDatabaseBuilder(context, AgentDatabase::class.java).build()
        try {
            val dao = db.conversationDao()
            val user = CloudTaskIdentity("https://fixture.invalid", "owner", "device", "fixture")
            val other = user.copy(credentialRef = "other")
            val isolated = dao.create(other, 0)
            check(dao.selected(user) == null)
            val first = dao.create(user, 1)
            for (size in listOf(1, 100, 500)) {
                db.withTransaction {
                    repeat(size - dao.list(user).size) { dao.create(user, it + 2L) }
                    dao.select(user, first.id)
                }
                suspend fun measure(fast: Boolean): Long {
                    val start = System.nanoTime()
                    repeat(5) {
                        val row = if (fast) dao.selected(user) else dao.list(user).singleOrNull { it.selected }
                        check(row == first)
                    }
                    return (System.nanoTime() - start) / 5000
                }
                repeat(12) { round ->
                    val fast = round % 2 == 0
                    val a = measure(fast)
                    val b = measure(!fast)
                    android.util.Log.i("SelectedPerf", "n=$size round=$round old=${if (fast) b else a} new=${if (fast) a else b}")
                }
            }
            dao.select(user, null)
            check(dao.selected(user) == null && dao.selected(other) == isolated)
        } finally {
            db.close()
        }
    }
}
