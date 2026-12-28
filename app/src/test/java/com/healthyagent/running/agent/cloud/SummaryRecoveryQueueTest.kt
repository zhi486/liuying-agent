package com.healthyagent.running.agent.cloud

import kotlinx.coroutines.*
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Test

@OptIn(ExperimentalCoroutinesApi::class)
class SummaryRecoveryQueueTest {
    @Test fun 恢复中撤权及连续删除合并为一次撤回检查() = runTest {
        val events = mutableListOf<Boolean>()
        val release = CompletableDeferred<Unit>()
        val queue = SummaryRecoveryQueue(this) { full ->
            events += full
            release.await()
        }
        queue.request(true)
        runCurrent()
        queue.request(false)
        queue.request(false)
        runCurrent()
        assertEquals(listOf(true), events)
        release.complete(Unit)
        runCurrent()
        assertEquals(listOf(true, false), events)
    }

    @Test fun 快速切回前台等待旧任务退出再恢复() = runTest {
        val events = mutableListOf<String>()
        val release = CompletableDeferred<Unit>()
        val queue = SummaryRecoveryQueue(this) {
            events += "开始"
            if (events.size == 1) try {
                awaitCancellation()
            } finally {
                withContext(NonCancellable) { release.await() }
                events += "退出"
            }
        }
        queue.request(true)
        runCurrent()
        queue.cancel()
        queue.request(true)
        runCurrent()
        release.complete(Unit)
        runCurrent()
        assertEquals(listOf("开始", "退出", "开始"), events)
    }

    @Test fun 进入后台丢弃补查信号且不重发() = runTest {
        var calls = 0
        val queue = SummaryRecoveryQueue(this) { calls++; awaitCancellation() }
        queue.request(true)
        runCurrent()
        queue.request(false)
        queue.cancel()
        runCurrent()
        assertEquals(1, calls)
    }
}
