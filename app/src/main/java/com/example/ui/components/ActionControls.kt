package com.example.ui.components

import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Bolt
import androidx.compose.material.icons.filled.GpsFixed
import androidx.compose.material.icons.filled.RocketLaunch
import androidx.compose.material.icons.filled.Sync
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.R
import com.example.game.HudTelemetry
import com.example.ui.theme.HostileCrimson
import com.example.ui.theme.HudCyan
import com.example.ui.theme.OrbitronFontFamily

private val TacticalBacking = Color(0x4D060E18)

@Composable
fun ActionControlsCluster(
    telemetry: HudTelemetry,
    onMissile: () -> Unit,
    onBoostChange: (Boolean) -> Unit,
    onRoll: () -> Unit,
    onToggleAutoFire: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val haptics = LocalHapticFeedback.current
    val missileAlert = telemetry.missiles == 0 || telemetry.locked
    val missileTargetColor = if (missileAlert) HostileCrimson else HudCyan

    Column(
        modifier = modifier,
        horizontalAlignment = Alignment.End,
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Row(
            horizontalArrangement = Arrangement.spacedBy(10.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            TacticalCircleButton(
                size = 52.dp,
                icon = Icons.Filled.GpsFixed,
                label = if (telemetry.autoFire) "AUTO" else "MAN",
                targetAccent = if (telemetry.autoFire) HudCyan else HudCyan.copy(alpha = 0.42f),
                progress = if (telemetry.autoFire) 1f else 0.25f,
                contentDesc = stringResource(R.string.cd_fire),
                testTag = "btn_auto_fire",
                onClick = {
                    haptics.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                    onToggleAutoFire()
                },
            )

            TacticalCircleButton(
                size = 56.dp,
                icon = Icons.Filled.Sync,
                label = "ROLL",
                targetAccent = if (telemetry.rollProgress >= 0.99f) HudCyan else HudCyan.copy(alpha = 0.38f),
                progress = telemetry.rollProgress,
                contentDesc = stringResource(R.string.cd_roll),
                testTag = "btn_roll",
                onClick = {
                    if (telemetry.rollProgress >= 0.99f) {
                        haptics.performHapticFeedback(HapticFeedbackType.LongPress)
                    }
                    onRoll()
                },
            )
        }

        Row(
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            verticalAlignment = Alignment.Bottom,
        ) {
            HoldBoostButton(
                boostPercent = telemetry.boost,
                onBoostChange = { active ->
                    if (active) haptics.performHapticFeedback(HapticFeedbackType.LongPress)
                    onBoostChange(active)
                },
            )

            Box {
                TacticalCircleButton(
                    size = 64.dp,
                    icon = Icons.Filled.RocketLaunch,
                    label = "MSL",
                    targetAccent = missileTargetColor,
                    progress = telemetry.missileProgress,
                    contentDesc = stringResource(R.string.cd_missile),
                    testTag = "btn_missile",
                    onClick = {
                        if (telemetry.missiles > 0) {
                            haptics.performHapticFeedback(HapticFeedbackType.LongPress)
                            onMissile()
                        }
                    },
                )

                val badgeBorder by animateColorAsState(
                    targetValue = if (missileAlert) HostileCrimson else HudCyan,
                    animationSpec = tween(durationMillis = 120, easing = FastOutSlowInEasing),
                    label = "missile_badge_border",
                )
                Box(
                    modifier = Modifier
                        .align(Alignment.TopEnd)
                        .offset(x = 2.dp, y = (-2).dp)
                        .size(20.dp)
                        .clip(CircleShape)
                        .background(Color(0xCC060E18))
                        .border(1.dp, badgeBorder, CircleShape),
                    contentAlignment = Alignment.Center,
                ) {
                    Text(
                        text = telemetry.missiles.toString(),
                        fontFamily = OrbitronFontFamily,
                        fontWeight = FontWeight.Medium,
                        fontSize = 9.sp,
                        letterSpacing = 0.sp,
                        color = badgeBorder,
                        maxLines = 1,
                    )
                }
            }
        }
    }
}

@Composable
private fun TacticalCircleButton(
    size: Dp,
    icon: ImageVector,
    label: String,
    targetAccent: Color,
    progress: Float,
    contentDesc: String,
    testTag: String,
    onClick: () -> Unit,
) {
    val accent by animateColorAsState(
        targetValue = targetAccent,
        animationSpec = tween(durationMillis = 120, easing = FastOutSlowInEasing),
        label = "${testTag}_accent",
    )
    val animatedProgress by animateFloatAsState(
        targetValue = progress.coerceIn(0f, 1f),
        animationSpec = tween(durationMillis = 120, easing = FastOutSlowInEasing),
        label = "${testTag}_progress",
    )

    Box(
        modifier = Modifier
            .size(size)
            .clip(CircleShape)
            .background(TacticalBacking)
            .clickable(onClick = onClick)
            .testTag(testTag)
            .semantics { contentDescription = contentDesc },
        contentAlignment = Alignment.Center,
    ) {
        Canvas(modifier = Modifier.fillMaxSize()) {
            val stroke = 1.5.dp.toPx()
            val radius = this.size.minDimension / 2f - stroke
            drawCircle(
                color = accent.copy(alpha = 0.22f),
                style = Stroke(width = 1.dp.toPx()),
                radius = radius,
            )
            drawArc(
                color = accent,
                startAngle = -90f,
                sweepAngle = 360f * animatedProgress,
                useCenter = false,
                style = Stroke(width = stroke, cap = StrokeCap.Butt),
            )
        }
        Column(
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(1.dp),
        ) {
            Icon(
                imageVector = icon,
                contentDescription = null,
                tint = accent,
                modifier = Modifier.size(if (size >= 60.dp) 20.dp else 17.dp),
            )
            Text(
                text = label,
                fontFamily = OrbitronFontFamily,
                fontWeight = FontWeight.Medium,
                fontSize = 8.sp,
                letterSpacing = 0.8.sp,
                color = accent,
                maxLines = 1,
            )
        }
    }
}

@Composable
private fun HoldBoostButton(
    boostPercent: Int,
    onBoostChange: (Boolean) -> Unit,
) {
    var pressed by remember { mutableStateOf(false) }
    val desc = stringResource(R.string.cd_boost)
    val lowBoost = boostPercent < 20
    val accent by animateColorAsState(
        targetValue = when {
            pressed -> HudCyan
            lowBoost -> HostileCrimson
            else -> HudCyan.copy(alpha = 0.85f)
        },
        animationSpec = tween(durationMillis = 120, easing = FastOutSlowInEasing),
        label = "boost_accent",
    )
    val animatedFill by animateFloatAsState(
        targetValue = (boostPercent / 100f).coerceIn(0f, 1f),
        animationSpec = tween(durationMillis = 110, easing = FastOutSlowInEasing),
        label = "boost_progress",
    )
    val bgAlpha by animateFloatAsState(
        targetValue = if (pressed) 0.24f else 0.0f,
        animationSpec = tween(durationMillis = 110, easing = FastOutSlowInEasing),
        label = "boost_bg_alpha",
    )

    Box(
        modifier = Modifier
            .size(58.dp)
            .clip(CircleShape)
            .background(if (pressed) HudCyan.copy(alpha = bgAlpha) else TacticalBacking)
            .testTag("btn_boost")
            .semantics { contentDescription = desc }
            .pointerInput(Unit) {
                awaitEachGesture {
                    val down = awaitFirstDown(requireUnconsumed = false)
                    pressed = true
                    onBoostChange(true)
                    do {
                        val event = awaitPointerEvent()
                        val change = event.changes.firstOrNull { it.id == down.id }
                        if (change == null || !change.pressed) break
                    } while (true)
                    pressed = false
                    onBoostChange(false)
                }
            },
        contentAlignment = Alignment.Center,
    ) {
        Canvas(modifier = Modifier.fillMaxSize()) {
            val stroke = 1.5.dp.toPx()
            val radius = size.minDimension / 2f - stroke
            drawCircle(
                color = accent.copy(alpha = 0.22f),
                style = Stroke(width = 1.dp.toPx()),
                radius = radius,
            )
            drawArc(
                color = accent,
                startAngle = -90f,
                sweepAngle = 360f * animatedFill,
                useCenter = false,
                style = Stroke(width = stroke, cap = StrokeCap.Butt),
            )
        }
        Column(
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(1.dp),
            modifier = Modifier.padding(top = 1.dp),
        ) {
            Icon(
                imageVector = Icons.Filled.Bolt,
                contentDescription = null,
                tint = accent,
                modifier = Modifier.size(18.dp),
            )
            Text(
                text = "BST",
                fontFamily = OrbitronFontFamily,
                fontWeight = FontWeight.Medium,
                fontSize = 8.sp,
                letterSpacing = 0.8.sp,
                color = accent,
                maxLines = 1,
            )
        }
    }
}
