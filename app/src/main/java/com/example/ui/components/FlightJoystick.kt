package com.example.ui.components

import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import com.example.ui.theme.HudCyan
import kotlin.math.hypot

@Composable
fun FlightJoystick(
    onInputChanged: (Float, Float) -> Unit,
    modifier: Modifier = Modifier,
) {
    var knobOffset by remember { mutableStateOf(Offset.Zero) }
    var isActive by remember { mutableStateOf(false) }

    val ringAlpha by animateFloatAsState(
        targetValue = if (isActive) 0.72f else 0.34f,
        animationSpec = tween(durationMillis = 120, easing = FastOutSlowInEasing),
        label = "joystick_ring_alpha",
    )

    Canvas(
        modifier = modifier
            .size(112.dp)
            .testTag("flight_joystick")
            .semantics { contentDescription = "Flight steering joystick" }
            .pointerInput(Unit) {
                awaitEachGesture {
                    val down = awaitFirstDown(requireUnconsumed = false)
                    isActive = true
                    val center = Offset(size.width / 2f, size.height / 2f)
                    val maxRadius = (size.width / 2f) * 0.72f

                    fun update(pos: Offset) {
                        val delta = pos - center
                        val dist = hypot(delta.x, delta.y)
                        val clamped = if (dist > maxRadius && dist > 0f) {
                            Offset(delta.x / dist * maxRadius, delta.y / dist * maxRadius)
                        } else {
                            delta
                        }
                        knobOffset = clamped
                        // Invert Y so dragging up pitches nose UP (+1)
                        onInputChanged(
                            (clamped.x / maxRadius).coerceIn(-1f, 1f),
                            (-clamped.y / maxRadius).coerceIn(-1f, 1f),
                        )
                    }

                    update(down.position)
                    do {
                        val event = awaitPointerEvent()
                        val change = event.changes.firstOrNull { it.id == down.id }
                        if (change != null && change.pressed) {
                            update(change.position)
                            change.consume()
                        } else {
                            break
                        }
                    } while (true)

                    isActive = false
                    knobOffset = Offset.Zero
                    onInputChanged(0f, 0f)
                }
            }
    ) {
        val center = Offset(size.width / 2f, size.height / 2f)
        val outerR = size.minDimension / 2f - 4.dp.toPx()

        // Subtle dark scrim for legibility over bright sky/clouds
        drawCircle(
            color = Color(0x36060E18),
            radius = outerR,
            center = center,
        )
        // Thin outer hairline ring
        drawCircle(
            color = HudCyan.copy(alpha = ringAlpha),
            radius = outerR,
            center = center,
            style = Stroke(width = 1.dp.toPx()),
        )
        // Subtle inner guide ring
        drawCircle(
            color = HudCyan.copy(alpha = ringAlpha * 0.28f),
            radius = outerR * 0.56f,
            center = center,
            style = Stroke(width = 0.8.dp.toPx()),
        )

        // Hairline crosshair ticks
        val tick = 6.dp.toPx()
        val inset = 3.dp.toPx()
        val tickColor = HudCyan.copy(alpha = ringAlpha * 0.7f)
        val tickW = 1.dp.toPx()
        drawLine(
            color = tickColor,
            start = Offset(center.x - outerR + inset, center.y),
            end = Offset(center.x - outerR + inset + tick, center.y),
            strokeWidth = tickW,
        )
        drawLine(
            color = tickColor,
            start = Offset(center.x + outerR - inset - tick, center.y),
            end = Offset(center.x + outerR - inset, center.y),
            strokeWidth = tickW,
        )
        drawLine(
            color = tickColor,
            start = Offset(center.x, center.y - outerR + inset),
            end = Offset(center.x, center.y - outerR + inset + tick),
            strokeWidth = tickW,
        )
        drawLine(
            color = tickColor,
            start = Offset(center.x, center.y + outerR - inset - tick),
            end = Offset(center.x, center.y + outerR - inset),
            strokeWidth = tickW,
        )

        // Minimalist hollow thumb reticle
        val knobCenter = center + knobOffset
        val knobR = 19.dp.toPx()
        drawCircle(
            color = HudCyan.copy(alpha = if (isActive) 0.16f else 0.08f),
            radius = knobR,
            center = knobCenter,
        )
        drawCircle(
            color = HudCyan.copy(alpha = if (isActive) 0.92f else 0.55f),
            radius = knobR,
            center = knobCenter,
            style = Stroke(width = 1.4.dp.toPx()),
        )
        drawCircle(
            color = HudCyan.copy(alpha = if (isActive) 0.9f else 0.45f),
            radius = 2.dp.toPx(),
            center = knobCenter,
        )
    }
}
