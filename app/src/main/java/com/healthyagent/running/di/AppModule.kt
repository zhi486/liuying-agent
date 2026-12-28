package com.healthyagent.running.di

import android.os.Build
import android.os.SystemClock
import com.healthyagent.running.agent.AgentTaskService
import com.healthyagent.running.agent.cloud.CloudAgentService
import com.healthyagent.running.agent.cloud.CloudChatConsent
import com.healthyagent.running.agent.cloud.CloudRunSummary
import com.healthyagent.running.agent.cloud.CloudAgentConfiguration
import com.healthyagent.running.agent.cloud.CloudDeviceCredentials
import com.healthyagent.running.agent.cloud.CloudTaskHttpClient
import com.healthyagent.running.agent.memory.MemoryService
import com.healthyagent.running.agent.memory.MemoryToolConsent
import com.healthyagent.running.agent.local.AgentDatabase
import com.healthyagent.running.ai.DeepseekCompanionTextSource
import com.healthyagent.running.data.local.DeepseekCredentialsStore
import com.healthyagent.running.coordinator.PausedHeartRateMonitor
import com.healthyagent.running.core.engine.RuleCatalog
import com.healthyagent.running.core.engine.RuleEngine
import com.healthyagent.running.core.model.RunConfig
import com.healthyagent.running.core.pipeline.RunningDataPipeline
import com.healthyagent.running.core.session.RunSessionManager
import com.healthyagent.running.coordinator.AndroidRunCommandDispatcher
import com.healthyagent.running.coordinator.AppCoordinator
import com.healthyagent.running.coordinator.RunCommandDispatcher
import com.healthyagent.running.data.local.AppDatabase
import com.healthyagent.running.data.local.RunSessionDao
import com.healthyagent.running.data.local.SettingsDataStore
import com.healthyagent.running.data.local.SettingsRepository
import com.healthyagent.running.data.local.SettingsSnapshot
import com.healthyagent.running.data.health.AndroidHealthConnectSync
import com.healthyagent.running.data.health.HealthConnectSync
import com.healthyagent.running.data.repository.RoomRunRepository
import com.healthyagent.running.data.repository.RunRepository
import com.healthyagent.running.data.sensor.SensorDataSource
import com.healthyagent.running.data.sensor.CompositeSensorDataSource
import com.healthyagent.running.data.sensor.ble.KeepB5BleDataSource
import com.healthyagent.running.data.sensor.location.PhoneGpsDataSource
import com.healthyagent.running.data.sensor.mock.MockScenario
import com.healthyagent.running.data.sensor.mock.MockSensorDataSource
import com.healthyagent.running.diagnostics.DiagnosticLogger
import com.healthyagent.running.diagnostics.FileDiagnosticLogger
import com.healthyagent.running.speech.AndroidAudioFocusController
import com.healthyagent.running.speech.AndroidAudioPlayerPort
import com.healthyagent.running.speech.AndroidBundledVoiceStore
import com.healthyagent.running.speech.AudioFocusController
import com.healthyagent.running.speech.PreparedVoicePlayer
import com.healthyagent.running.speech.VoicePolicyTtsEngine
import com.healthyagent.running.speech.OkHttpFishSynthesisClient
import com.healthyagent.running.speech.SpeechBus
import com.healthyagent.running.speech.TtsEngine
import com.healthyagent.running.ui.history.HistoryViewModel
import com.healthyagent.running.ui.running.RunningViewModel
import com.healthyagent.running.ui.settings.SettingsViewModel
import java.io.File
import java.util.concurrent.atomic.AtomicReference
import kotlin.time.AbstractLongTimeSource
import kotlin.time.DurationUnit
import kotlin.time.TimeSource
import kotlinx.coroutines.runBlocking
import org.koin.android.ext.koin.androidContext
import org.koin.core.module.dsl.viewModel
import org.koin.dsl.module

/**
 * Koin DI 模块定义
 */
val appModule = module {
    single { AgentDatabase.create(androidContext()) }
    single { AgentTaskService(get<AgentDatabase>().taskDao()) }
    single { MemoryService(get<AgentDatabase>().memoryDao()) }
    single { CloudDeviceCredentials.create(androidContext()) }
    single {
        com.healthyagent.running.agent.voice.VoiceInputService(
            com.healthyagent.running.agent.cloud.CloudVoiceStreamClient(get<CloudAgentConfiguration>()::read,
                get<CloudDeviceCredentials>(), com.healthyagent.running.agent.voice.AndroidVoiceRecorder()),
        )
    }
    single { CloudAgentConfiguration(File(androidContext().noBackupFilesDir, "cloud-agent/identity.json"), get()) }
    single { CloudChatConsent.create(File(androidContext().noBackupFilesDir, "cloud-agent/chat-consent.json")) }
    single { MemoryToolConsent.create(File(androidContext().noBackupFilesDir, "cloud-agent/memory-consent.json")) }
    single { com.healthyagent.running.agent.mcp.McpPrivateConfiguration.create(androidContext()) }
    single { com.healthyagent.running.agent.mcp.McpTaskConfirmation() }
    single {
        com.healthyagent.running.agent.mcp.McpTaskRunner(get<CloudAgentConfiguration>()::read, get(),
            api = { CloudTaskHttpClient(it.origin, get<CloudDeviceCredentials>()) },
            management = { CloudTaskHttpClient(it.origin, get<CloudDeviceCredentials>()) },
            confirm = get<com.healthyagent.running.agent.mcp.McpTaskConfirmation>()::ask)
    }
    single { com.healthyagent.running.agent.mcp.McpDiscoveryJournal.create(File(androidContext().noBackupFilesDir, "mcp-discoveries")) }
    single {
        com.healthyagent.running.agent.mcp.McpDiscoveryService(get<CloudAgentConfiguration>()::read, get(),
            apiFactory = { CloudTaskHttpClient(it.origin, get<CloudDeviceCredentials>()) }, journal = get())
    }
    single {
        com.healthyagent.running.agent.mcp.McpManagementService(get<CloudAgentConfiguration>()::read, get(),
            api = { CloudTaskHttpClient(it.origin, get<CloudDeviceCredentials>()) }, discovery = get())
    }
    single {
        val configuration = get<CloudAgentConfiguration>()
        val credentials = get<CloudDeviceCredentials>()
        val runDao = get<RunSessionDao>()
        val summaryConsent = CloudChatConsent.create(File(androidContext().noBackupFilesDir, "cloud-agent/summary-consent.json"), "conversation-summary")
        CloudAgentService(get(), configuration::read, { CloudTaskHttpClient(it.origin, credentials, streaming = true) },
            loadRunSummary = { id -> runDao.getSession(id)?.let(CloudRunSummary::from) }, chatConsent = get(), memoryConsent = get(), mcpRunner = get(),
            summaryCredentials = credentials, summaryConsent = summaryConsent,
            summaryGenerationAllowed = summaryConsent::enabled, summaryContextAllowed = summaryConsent::enabled,
            chatSpeech = get(), speechAllowed = {
                val settings = get<AtomicReference<SettingsSnapshot>>().get()
                settings.ttsEnabled && settings.fishApiKey.isNotBlank() && settings.fishReferenceId.isNotBlank() &&
                    get<RunSessionManager>().currentState !in setOf(
                        com.healthyagent.running.core.model.RunState.PREPARING,
                        com.healthyagent.running.core.model.RunState.RUNNING,
                        com.healthyagent.running.core.model.RunState.PAUSED)
            })
    }
    single { DeepseekCredentialsStore(File(androidContext().noBackupFilesDir, "deepseek/key")) }

    single<DiagnosticLogger> {
        FileDiagnosticLogger(File(androidContext().filesDir, "diagnostics"))
    }
    single<AudioFocusController> {
        AndroidAudioFocusController(androidContext())
    }
    // 包括手机休眠的经过时间；不改变 UI 时间戳或去重的墙上时钟。
    single<TimeSource> {
        object : AbstractLongTimeSource(DurationUnit.NANOSECONDS) {
            override fun read(): Long = SystemClock.elapsedRealtimeNanos()
        }
    }
    single {
        PausedHeartRateMonitor()
    }

    // 跑步配置（默认值）
    single {
        RunConfig(
            targetPaceSecPerKm = 360.0,    // 目标配速 6:00/km
            targetDistanceMeters = 5000.0, // 目标 5 公里
            maxHeartRate = 180,
            ttsEnabled = true,
            ttsMinIntervalSec = 4,
            llmEnabled = false,            // 新 AI 陪伴必须由用户显式开启。
        )
    }

    // 模拟器保留可复现脚本；真机使用手机 GPS 主链路，Keep B5 仅补充心率和电量。
    single<SensorDataSource> {
        val scenarioKey = runBlocking {
            get<SettingsRepository>().current().mockScenario
        }
        if (isProbablyEmulator()) {
            MockSensorDataSource(scenario = mockScenarioFromKey(scenarioKey))
        } else {
            CompositeSensorDataSource(
                phone = PhoneGpsDataSource(androidContext()),
                wearable = KeepB5BleDataSource(androidContext(), diagnosticLogger = get()),
            )
        }
    }

    // 数据处理管道
    single {
        RunningDataPipeline(get<RunConfig>())
    }

    // ── Phase 2: 规则引擎 ──
    single {
        RuleEngine(
            rules = RuleCatalog.defaultRules(get<TimeSource>()),
            initialConfig = get(),
            diagnosticLogger = get(),
        )
    }

    // 设置接纳时同步更新；在线工厂只读取快照，不阻塞或启动额外订阅。
    single {
        AtomicReference(runBlocking { get<SettingsRepository>().current() })
    }

    // 每次事件独立准备在线语音；本地只使用已经核验的固定音频。
    single<TtsEngine> {
        val logger = get<DiagnosticLogger>()
        val focus = get<AudioFocusController>()
        val context = androidContext()
        val settingsReference = get<AtomicReference<SettingsSnapshot>>()
        VoicePolicyTtsEngine(
            bundledStore = AndroidBundledVoiceStore(context),
            onlineFactory = {
                val settings = settingsReference.get()
                if (settings.fishApiKey.isBlank() || settings.fishReferenceId.isBlank()) null else {
                    OkHttpFishSynthesisClient(
                        apiKey = settings.fishApiKey,
                        referenceId = settings.fishReferenceId,
                        cacheDirectory = File(context.cacheDir, "tts_cache"),
                        readCache = false,
                    )
                }
            },
            companionTextSource = DeepseekCompanionTextSource(diagnosticLogger = get()),
            playerFactory = { PreparedVoicePlayer({ AndroidAudioPlayerPort() }, focus, logger) },
            diagnosticLogger = logger,
            timeSource = get(),
        )
    }

    // ── Phase 2: SpeechBus ──
    single {
        SpeechBus(ttsEngine = get(), diagnosticLogger = get(), timeSource = get())
    }

    // ── Phase 3: 数据库 ──
    single {
        AppDatabase.getInstance(androidContext())
    }

    // ── Phase 6: 设置持久化 ──
    single {
        SettingsDataStore(androidContext())
    }
    single<SettingsRepository> { get<SettingsDataStore>() }

    single<RunSessionDao> {
        get<AppDatabase>().runSessionDao()
    }

    // ── Phase 3: 仓库 ──
    single<RunRepository> {
        RoomRunRepository(get())
    }

    // Health Connect 与协调器、Activity 权限回调共享同一状态实例。
    single<HealthConnectSync> {
        AndroidHealthConnectSync(androidContext())
    }

    // ── Phase 3: 会话管理器 ──
    single {
        RunSessionManager()
    }

    // ── Phase 4: LLM 异步分析（直连 Anthropic API，户外场景可用）──
    single<com.healthyagent.running.ai.LlmClient> {
        // 从 LlmConfig.apiKey 动态读取密钥（设置页配置后即时生效）
        com.healthyagent.running.ai.AnthropicLlmClient()
    }

    single {
        com.healthyagent.running.ai.AnalysisManager(client = get()).also { manager ->
            manager.speechBus = get()
        }
    }

    // ── 紧急指令预生成缓存 ──
    single {
        com.healthyagent.running.ai.EmergencyPhraseCache(llmClient = get())
    }

    // ── 应用级运行协调器：生命周期独立于 Activity 与 WebView ──
    single {
        AppCoordinator(
            sensorDataSource = get(),
            pipeline = get(),
            runConfig = get(),
            ruleEngine = get(),
            speechBus = get(),
            sessionManager = get(),
            repository = get(),
            settingsRepository = get(),
            healthConnectSync = get(),
            analysisManager = get(),
            emergencyPhraseCache = get(),
            pausedHeartRateMonitor = get(),
            onVoiceSettingsChanged = get<AtomicReference<SettingsSnapshot>>()::set,
            realtimeMillis = SystemClock::elapsedRealtime,
            diagnosticLogger = get(),
            deepseekCredentialsStore = get(),
        )
    }
    single<RunCommandDispatcher> {
        AndroidRunCommandDispatcher(
            context = androidContext(),
            coordinator = get(),
        )
    }

    // ── UI 状态持有者：仅适配协调器快照，不编排业务 ──
    viewModel {
        RunningViewModel(
            coordinator = get(),
            commandDispatcher = get(),
        )
    }
    viewModel { HistoryViewModel(repository = get()) }
    viewModel { SettingsViewModel(settingsRepository = get(), coordinator = get()) }
}

/** 将持久化键映射为模拟场景；未知旧值安全回退到轻松跑。 */
private fun mockScenarioFromKey(key: String): MockScenario = when (key) {
    "SPEED_TEST" -> MockScenario.SPEED_TEST
    "PROGRESSIVE" -> MockScenario.PROGRESSIVE
    "HEART_RATE_SPIKE" -> MockScenario.HEART_RATE_SPIKE
    "CADENCE_DROP" -> MockScenario.CADENCE_DROP
    else -> MockScenario.EASY_RUN
}

private fun isProbablyEmulator(): Boolean {
    val fingerprint = Build.FINGERPRINT.lowercase()
    val model = Build.MODEL.lowercase()
    val product = Build.PRODUCT.lowercase()
    return fingerprint.startsWith("generic") ||
        fingerprint.contains("emulator") ||
        model.contains("sdk_gphone") ||
        model.contains("emulator") ||
        product.contains("sdk_gphone")
}
