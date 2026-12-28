package com.healthyagent.running.ui.settings

import android.app.Activity
import android.app.Dialog
import android.content.res.Configuration
import android.graphics.Color
import android.graphics.drawable.ColorDrawable
import android.graphics.drawable.GradientDrawable
import android.view.Gravity
import android.view.Window
import android.widget.TextView
import android.widget.Button
import android.text.InputType
import android.view.View
import android.view.WindowManager
import android.view.inputmethod.EditorInfo
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import com.healthyagent.running.agent.cloud.CloudAgentConfiguration
import kotlinx.coroutines.*

/** 不回填凭据、不进 Web、不存窗口状态；关闭即清除输入。 */
class CloudAgentConfigDialog(private val activity: Activity, private val scope: CoroutineScope,
    private val configuration: CloudAgentConfiguration, private val onClosed: () -> Unit) {
    private val dark = activity.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK == Configuration.UI_MODE_NIGHT_YES
    private val ink = if (dark) Color.WHITE else 0xff19221f.toInt()
    private val muted = if (dark) 0xffbcc7c2.toInt() else 0xff59655f.toInt()
    private val surface = if (dark) 0xff181c1b.toInt() else 0xfff6f7f7.toInt()
    private val card = if (dark) 0xff282e2c.toInt() else Color.WHITE
    private fun dp(value: Int) = (value * activity.resources.displayMetrics.density + .5f).toInt()
    private fun fill(start: Int, end: Int = start) =
        GradientDrawable(GradientDrawable.Orientation.LEFT_RIGHT, intArrayOf(start, end)).apply {
            cornerRadius = dp(14).toFloat()
        }

    private fun field(hintText: String, secret: Boolean = false) = EditText(activity).apply {
        id = View.generateViewId()
        hint = hintText
        textSize = 15f
        setTextColor(ink)
        setHintTextColor(muted)
        minHeight = dp(50)
        background = fill(card).apply { setStroke(dp(1), if (dark) 0xff46514c.toInt() else 0xffdfe5e1.toInt()) }
        setPadding(dp(14), dp(10), dp(14), dp(10))
        inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS or
            if (secret) InputType.TYPE_TEXT_VARIATION_PASSWORD else InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD
        setSingleLine(true); isSaveEnabled = false; setFreezesText(false)
        importantForAutofill = View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS
        imeOptions = imeOptions or EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING
    }
    private val origin = field("https://…（不带路径）")
    private val owner = field("填写 ownerId")
    private val device = field("填写 deviceId")
    private val bearer = field("lyd_ 开头的设备凭据", true)
    internal val fields = listOf(origin, owner, device, bearer)
    private var opened = false
    private var previouslySecure = false
    private var job: Job? = null
    private fun label(value: String, size: Float, color: Int = ink) = TextView(activity).apply {
        text = value
        textSize = size
        setTextColor(color)
        setPadding(0, dp(12), 0, dp(6))
    }
    private val save = Button(activity).apply {
        text = "保存配置"
        textSize = 16f
        setTextColor(0xff19221f.toInt())
        background = fill(0xffcff2df.toInt(), 0xfffff3be.toInt())
        minHeight = dp(50)
    }
    internal val dialog = Dialog(activity).apply {
        requestWindowFeature(Window.FEATURE_NO_TITLE)
        window?.apply {
            setBackgroundDrawable(ColorDrawable(Color.TRANSPARENT))
            setGravity(Gravity.BOTTOM)
            setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE)
            setDimAmount(.36f)
        }
        val form = LinearLayout(activity).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(20), dp(12), dp(20), dp(20))
            background = GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM, intArrayOf(
                if (dark) 0xff23312b.toInt() else 0xffedf5e7.toInt(), surface, surface
            )).apply {
                val r = dp(24).toFloat()
                cornerRadii = floatArrayOf(r,r,r,r,0f,0f,0f,0f)
            }
            addView(label("在线 Agent 私密配置", 21f).apply { paint.isFakeBoldText = true })
            addView(label("仅连接你信任的服务。凭据在本机加密，不参与备份。保存不会联网或授权发送。", 13f, muted))
            val names = listOf("云服务地址", "用户标识 · ownerId", "设备标识 · deviceId", "设备凭据（非模型密钥）")
            fields.forEachIndexed { index, input ->
                addView(label(names[index], 14f).apply { labelFor = input.id })
                addView(input, -1, -2)
            }
            addView(label("切换配置后仅显示新身份的在线任务，旧记录保留且不会转发。", 13f, muted))
            addView(LinearLayout(activity).apply {
                setPadding(0, dp(10), 0, 0)
                addView(Button(activity).apply {
                    text = "取消"
                    setTextColor(ink)
                    background = fill(card)
                    minHeight = dp(50)
                    setOnClickListener { cancel() }
                }, LinearLayout.LayoutParams(0, -1, 1f).apply { marginEnd = dp(12) })
                addView(save, LinearLayout.LayoutParams(0, -2, 2f))
            })
        }
        setContentView(ScrollView(activity).apply { addView(form) })
        window?.setLayout(minOf(activity.resources.displayMetrics.widthPixels, dp(520)), -2)
    }
    fun show() {
        if (opened || activity.isFinishing || activity.isDestroyed) return
        previouslySecure = activity.window.attributes.flags and WindowManager.LayoutParams.FLAG_SECURE != 0
        activity.window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        dialog.window?.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        opened = true
        dialog.setOnDismissListener { finish() }
        dialog.setOnShowListener {
            save.setOnClickListener {
                if (!opened || job?.isActive == true) return@setOnClickListener
                val values = fields.map { it.text.toString() }
                job = scope.launch {
                    try {
                        withContext(Dispatchers.IO) { configuration.save(values[0], values[1], values[2], values[3]) }
                        dismiss()
                    } catch (cancelled: CancellationException) { throw cancelled }
                    catch (_: Exception) { if (opened) bearer.error = "保存失败，请检查地址、身份与设备凭据格式" }
                }
            }
        }
        try { dialog.show() } catch (_: Exception) { dismiss() }
    }
    fun dismiss() { dialog.dismiss(); finish() }
    private fun finish() {
        if (!opened) return
        opened = false; fields.forEach { it.text.clear() }; job?.cancel()
        if (!previouslySecure) activity.window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
        onClosed()
    }
}
