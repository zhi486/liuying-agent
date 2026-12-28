package com.healthyagent.running.coordinator

import com.healthyagent.running.core.model.RoutePoint
import com.healthyagent.running.core.model.RunSession
import com.healthyagent.running.core.model.RunState
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class RoutePreviewTest {
    @Test
    fun projectsRecentRouteWithoutLocationCoordinates() {
        val points = (0 until 100).map { index ->
            RoutePoint(10.0 + index * 0.0001, 120.0, index.toLong(), 5.0)
        }
        val session = RunSession("route", 0, routePoints = points, runState = RunState.RUNNING)
        val preview = session.routePreview()
        assertEquals(96, preview.size)
        assertTrue(preview.all { it.x == 0.5 && it.y in 0.0..1.0 })
        assertEquals(1.0, preview.first().y, 0.000001)
        assertEquals(0.0, preview.last().y, 0.000001)
        assertEquals(preview, session.copy(runState = RunState.PAUSED).routePreview())
        assertTrue(session.copy(runState = RunState.FINISHED).routePreview().isEmpty())
        assertTrue(session.copy(routePoints = listOf(points.first(), points.first())).routePreview().isEmpty())
    }
}
