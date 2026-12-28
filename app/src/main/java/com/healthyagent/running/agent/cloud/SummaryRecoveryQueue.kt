package com.healthyagent.running.agent.cloud

import kotlinx.coroutines.*

internal class SummaryRecoveryQueue(
    private val scope: CoroutineScope,
    private val recover: suspend (full: Boolean) -> Unit,
) {
    private var job: Job? = null
    // null 表示无待办。回到前台的完整恢复优先于仅处理撤回。
    private var pending: Boolean? = null

    @Synchronized fun request(full: Boolean) {
        if (job != null) {
            pending = full || pending == true
            return
        }
        val next = scope.launch(start = CoroutineStart.LAZY) { recover(full) }
        job = next
        next.invokeOnCompletion { finished() }
        next.start()
    }

    @Synchronized private fun finished() {
        job = null
        val full = pending ?: return
        pending = null
        request(full)
    }

    @Synchronized fun cancel() {
        pending = null
        job?.cancel()
    }
}
