package com.example.ui.components

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.animateIntAsState
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.VolumeOff
import androidx.compose.material.icons.automirrored.filled.VolumeUp
import androidx.compose.material.icons.filled.Pause
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.Shadow
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.rotate
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.R
import com.example.game.HudTelemetry
import com.example.game.RadarBlip
import com.example.ui.theme.HostileCrimson
import com.example.ui.theme.HudCyan
import com.example.ui.theme.OrbitronFontFamily
import kotlin.math.min

private val HudShadow = Shadow(
    color = Color(0xC0060E18),
    offset = Offset(0f, 1f),
    blurRadius = 4f,
)

private fun hudText(size: Float, color: Color, weight: FontWeight = FontWeight.Medium) = TextStyle(
    fontFamily = OrbitronFontFamily,
    fontWeight = weight,
    fontSize = size.sp,
    letterSpacing = 1.1.sp,
    color = color,
    shadow = HudShadow,
)

/**
 * Clean minimalist AAA avionics HUD:
 * - Single font (Orbitron), single main color (HudCyan), single warning color (HostileCrimson)
 * - Thin hairline geometry, small numeric text, generous open sky, center kept 100% clear
 * - Fast animated transitions on every value and live enemy radar blips
 */
@Composable
fun FlightHudOverlay(
    telemetry: HudTelemetry,
    muted: Boolean,
    onPause: () -> Unit,
    onToggleMute: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val hullRatio by animateFloatAsState(
        targetValue = (telemetry.hull.toFloat() / telemetry.maxHull.toFloat()).coerceIn(0f, 1f),
        animationSpec = tween(140, easing = FastOutSlowInEasing),
        label = "hull_ratio",
    )
    val shieldRatio by animateFloatAsState(
        targetValue = (telemetry.shield.toFloat() / telemetry.maxShield.toFloat()).coerceIn(0f, 1f),
        animationSpec = tween(140, easing = FastOutSlowInEasing),
        label = "shield_ratio",
    )
    val boostRatio by animateFloatAsState(
        targetValue = (telemetry.boost / 100f).coerceIn(0f, 1f),
        animationSpec = tween(120, easing = FastOutSlowInEasing),
        label = "boost_ratio",
    )
    val animSpeed by animateIntAsState(
        targetValue = telemetry.speedKmh,
        animationSpec = tween(120, easing = FastOutSlowInEasing),
        label = "speed_val",
    )
    val animAlt by animateIntAsState(
        targetValue = telemetry.altitudeM,
        animationSpec = tween(120, easing = FastOutSlowInEasing),
        label = "alt_val",
    )
    val animScore by animateIntAsState(
        targetValue = telemetry.score,
        animationSpec = tween(130, easing = FastOutSlowInEasing),
        label = "score_val",
    )
    val lowHull = hullRatio < 0.35f
    val hullColor by animateColorAsState(
        targetValue = if (lowHull) HostileCrimson else HudCyan,
        animationSpec = tween(150),
        label = "hull_color",
    )
    val ammoColor by animateColorAsState(
        targetValue = if (telemetry.locked || telemetry.missiles == 0) HostileCrimson else HudCyan,
        animationSpec = tween(140),
        label = "ammo_color",
    )

    Box(
        modifier = modifier
            .fillMaxSize()
            .padding(horizontal = 12.dp, vertical = 6.dp),
    ) {
        // -----------------------------------------------------------------
        // TOP-LEFT: Ultra-thin Hull & Shield status
        // -----------------------------------------------------------------
        Column(
            modifier = Modifier.align(Alignment.TopStart),
            verticalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            HairlineMeter(
                label = "HUL",
                value = telemetry.hull.toString().padStart(3, '0'),
                ratio = hullRatio,
                color = hullColor,
                barHeight = 2.5.dp,
            )
            HairlineMeter(
                label = "SHD",
                value = telemetry.shield.toString().padStart(2, '0'),
                ratio = shieldRatio,
                color = HudCyan.copy(alpha = 0.72f),
                barHeight = 1.5.dp,
            )
        }

        // -----------------------------------------------------------------
        // TOP-CENTER: Floating minimal score / wave / boss line
        // -----------------------------------------------------------------
        Column(
            modifier = Modifier
                .align(Alignment.TopCenter)
                .padding(top = 1.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Text(
                text = animScore.toString().padStart(6, '0'),
                style = hudText(15f, HudCyan.copy(alpha = 0.92f), FontWeight.Bold),
            )
            Row(
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    text = "W${telemetry.wave.toString().padStart(2, '0')}",
                    style = hudText(9f, HudCyan.copy(alpha = 0.62f)),
                )
                if (telemetry.combo > 1) {
                    Text(
                        text = "x${telemetry.combo}",
                        style = hudText(9f, HostileCrimson, FontWeight.Bold),
                    )
                }
            }
            AnimatedVisibility(
                visible = telemetry.bossActive,
                enter = fadeIn(tween(150)),
                exit = fadeOut(tween(150)),
            ) {
                val bossRatio by animateFloatAsState(
                    targetValue = telemetry.bossHpRatio.coerceIn(0f, 1f),
                    animationSpec = tween(140, easing = FastOutSlowInEasing),
                    label = "boss_hp",
                )
                Column(
                    modifier = Modifier.padding(top = 6.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    Text(
                        text = "TGT",
                        style = hudText(8f, HostileCrimson),
                    )
                    Spacer(Modifier.height(2.dp))
                    Box(
                        modifier = Modifier
                            .width(124.dp)
                            .height(2.dp)
                            .background(HostileCrimson.copy(alpha = 0.22f)),
                    ) {
                        Box(
                            modifier = Modifier
                                .fillMaxWidth(bossRatio)
                                .height(2.dp)
                                .background(HostileCrimson),
                        )
                    }
                }
            }
        }

        // -----------------------------------------------------------------
        // TOP-RIGHT: Live mini enemy radar + thin mute/pause controls
        // -----------------------------------------------------------------
        Row(
            modifier = Modifier.align(Alignment.TopEnd),
            verticalAlignment = Alignment.Top,
            horizontalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            MiniRadar(
                blips = telemetry.radarBlips,
                locked = telemetry.locked,
                modifier = Modifier
                    .padding(top = 2.dp, end = 2.dp)
                    .size(64.dp),
            )
            Column(
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(0.dp),
            ) {
                IconButton(
                    onClick = onToggleMute,
                    modifier = Modifier
                        .clip(CircleShape)
                        .testTag("btn_mute"),
                ) {
                    Box(
                        modifier = Modifier
                            .size(30.dp)
                            .border(1.dp, HudCyan.copy(alpha = if (muted) 0.25f else 0.5f), CircleShape),
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(
                            imageVector = if (muted) Icons.AutoMirrored.Filled.VolumeOff else Icons.AutoMirrored.Filled.VolumeUp,
                            contentDescription = stringResource(if (muted) R.string.cd_sound_off else R.string.cd_sound_on),
                            tint = if (muted) HudCyan.copy(alpha = 0.42f) else HudCyan.copy(alpha = 0.88f),
                            modifier = Modifier.size(16.dp),
                        )
                    }
                }
                IconButton(
                    onClick = onPause,
                    modifier = Modifier
                        .clip(CircleShape)
                        .testTag("btn_pause"),
                ) {
                    Box(
                        modifier = Modifier
                            .size(30.dp)
                            .border(1.dp, HudCyan.copy(alpha = 0.5f), CircleShape),
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(
                            imageVector = Icons.Filled.Pause,
                            contentDescription = stringResource(R.string.cd_pause),
                            tint = HudCyan.copy(alpha = 0.9f),
                            modifier = Modifier.size(16.dp),
                        )
                    }
                }
            }
        }

        // -----------------------------------------------------------------
        // MID-LEFT EDGE: Speed readout + hairline vertical tape + boost bar
        // -----------------------------------------------------------------
        Row(
            modifier = Modifier
                .align(Alignment.CenterStart)
                .padding(bottom = 28.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(5.dp),
        ) {
            VerticalTickRail(
                offsetFraction = (animSpeed % 200) / 200f,
                alignRight = false,
                fillRatio = boostRatio,
                color = HudCyan,
            )
            Column(verticalArrangement = Arrangement.spacedBy(1.dp)) {
                Text(
                    text = "SPD",
                    style = hudText(8f, HudCyan.copy(alpha = 0.52f)),
                )
                Text(
                    text = animSpeed.toString(),
                    style = hudText(12f, HudCyan.copy(alpha = 0.92f), FontWeight.Bold),
                )
            }
        }

        // -----------------------------------------------------------------
        // MID-RIGHT EDGE: Altitude readout + hairline tape + missile ammo pips
        // -----------------------------------------------------------------
        Column(
            modifier = Modifier
                .align(Alignment.CenterEnd)
                .padding(bottom = 28.dp),
            horizontalAlignment = Alignment.End,
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(5.dp),
            ) {
                Column(
                    horizontalAlignment = Alignment.End,
                    verticalArrangement = Arrangement.spacedBy(1.dp),
                ) {
                    Text(
                        text = "ALT",
                        style = hudText(8f, HudCyan.copy(alpha = 0.52f)),
                    )
                    Text(
                        text = "${animAlt}M",
                        style = hudText(12f, HudCyan.copy(alpha = 0.92f), FontWeight.Bold),
                    )
                }
                VerticalTickRail(
                    offsetFraction = (animAlt % 200) / 200f,
                    alignRight = true,
                    fillRatio = null,
                    color = HudCyan,
                )
            }

            // Crisp minimal missile ammo pips with live reload indicator
            Column(
                horizontalAlignment = Alignment.End,
                verticalArrangement = Arrangement.spacedBy(3.dp),
            ) {
                Text(
                    text = "MSL ${telemetry.missiles}/${telemetry.maxMissiles}",
                    style = hudText(8f, ammoColor.copy(alpha = 0.85f)),
                )
                Row(horizontalArrangement = Arrangement.spacedBy(3.dp)) {
                    for (i in 0 until telemetry.maxMissiles) {
                        val filled = i < telemetry.missiles
                        val reloading = i == telemetry.missiles && telemetry.missiles < telemetry.maxMissiles
                        val pipFill by animateFloatAsState(
                            targetValue = when {
                                filled -> 1f
                                reloading -> telemetry.missileProgress.coerceIn(0f, 1f)
                                else -> 0f
                            },
                            animationSpec = tween(120, easing = FastOutSlowInEasing),
                            label = "msl_pip_$i",
                        )
                        Box(
                            modifier = Modifier
                                .width(12.dp)
                                .height(3.dp)
                                .background(ammoColor.copy(alpha = 0.18f)),
                        ) {
                            Box(
                                modifier = Modifier
                                    .fillMaxWidth(pipFill)
                                    .height(3.dp)
                                    .background(if (filled) ammoColor else ammoColor.copy(alpha = 0.58f)),
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun HairlineMeter(
    label: String,
    value: String,
    ratio: Float,
    color: Color,
    barHeight: androidx.compose.ui.unit.Dp,
) {
    Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
        Row(
            modifier = Modifier.width(88.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.Bottom,
        ) {
            Text(text = label, style = hudText(8f, color.copy(alpha = 0.72f)))
            Text(text = value, style = hudText(10f, color, FontWeight.Bold))
        }
        Box(
            modifier = Modifier
                .width(88.dp)
                .height(barHeight)
                .background(color.copy(alpha = 0.18f)),
        ) {
            Box(
                modifier = Modifier
                    .fillMaxWidth(ratio.coerceIn(0f, 1f))
                    .height(barHeight)
                    .background(color),
            )
        }
    }
}

@Composable
private fun VerticalTickRail(
    offsetFraction: Float,
    alignRight: Boolean,
    fillRatio: Float?,
    color: Color,
) {
    Canvas(
        modifier = Modifier
            .width(12.dp)
            .height(64.dp),
    ) {
        val w = size.width
        val h = size.height
        val railX = if (alignRight) w - 1f else 1f
        val dir = if (alignRight) -1f else 1f

        // Thin vertical spine
        drawLine(
            color = color.copy(alpha = 0.28f),
            start = Offset(railX, 0f),
            end = Offset(railX, h),
            strokeWidth = 1.dp.toPx(),
        )
        // Optional subtle boost energy fill on left speed rail
        if (fillRatio != null) {
            val fillH = h * fillRatio.coerceIn(0f, 1f)
            drawLine(
                color = color.copy(alpha = 0.85f),
                start = Offset(railX, h),
                end = Offset(railX, h - fillH),
                strokeWidth = 2.dp.toPx(),
            )
        }
        // Scrolling thin tick marks
        val count = 5
        val step = h / count
        for (i in 0..count) {
            val y = ((i * step) + offsetFraction * step) % h
            val len = if (i % 2 == 0) 7.dp.toPx() else 4.dp.toPx()
            drawLine(
                color = color.copy(alpha = 0.55f),
                start = Offset(railX, y),
                end = Offset(railX + dir * len, y),
                strokeWidth = 0.8.dp.toPx(),
            )
        }
    }
}

@Composable
private fun MiniRadar(
    blips: List<RadarBlip>,
    locked: Boolean,
    modifier: Modifier = Modifier,
) {
    val infinite = rememberInfiniteTransition(label = "radar")
    val sweep by infinite.animateFloat(
        initialValue = 0f,
        targetValue = 360f,
        animationSpec = infiniteRepeatable(
            animation = tween(2600, easing = LinearEasing),
            repeatMode = RepeatMode.Restart,
        ),
        label = "radar_sweep",
    )
    val ringColor by animateColorAsState(
        targetValue = if (locked) HostileCrimson.copy(alpha = 0.72f) else HudCyan.copy(alpha = 0.48f),
        animationSpec = tween(140),
        label = "radar_ring",
    )

    Canvas(modifier = modifier) {
        val r = min(size.width, size.height) / 2f - 1.dp.toPx()
        val cx = size.width / 2f
        val cy = size.height / 2f
        val center = Offset(cx, cy)

        // Subtle tinted translucent backing for legibility over bright clouds
        drawCircle(
            color = Color(0x45060E18),
            radius = r,
            center = center,
        )
        // Outer & inner hairline range rings
        drawCircle(
            color = ringColor,
            radius = r,
            center = center,
            style = Stroke(width = 1.dp.toPx()),
        )
        drawCircle(
            color = HudCyan.copy(alpha = 0.16f),
            radius = r * 0.5f,
            center = center,
            style = Stroke(width = 0.7.dp.toPx()),
        )
        // Thin crosshairs
        drawLine(HudCyan.copy(alpha = 0.14f), Offset(cx - r, cy), Offset(cx + r, cy), 0.7.dp.toPx())
        drawLine(HudCyan.copy(alpha = 0.14f), Offset(cx, cy - r), Offset(cx, cy + r), 0.7.dp.toPx())

        // Soft rotating radar sweep wedge
        rotate(degrees = sweep, pivot = center) {
            drawArc(
                brush = Brush.sweepGradient(
                    0f to Color.Transparent,
                    0.82f to Color.Transparent,
                    1f to HudCyan.copy(alpha = 0.24f),
                    center = center,
                ),
                startAngle = -90f,
                sweepAngle = 55f,
                useCenter = true,
                topLeft = Offset(cx - r, cy - r),
                size = Size(r * 2f, r * 2f),
            )
            drawLine(
                color = HudCyan.copy(alpha = 0.5f),
                start = center,
                end = Offset(cx, cy - r),
                strokeWidth = 0.8.dp.toPx(),
            )
        }

        // Player chevron anchored near lower center (forward is UP)
        val py = cy + r * 0.34f
        val playerPath = Path().apply {
            moveTo(cx, py - 4.dp.toPx())
            lineTo(cx - 3.dp.toPx(), py + 2.5.dp.toPx())
            lineTo(cx + 3.dp.toPx(), py + 2.5.dp.toPx())
            close()
        }
        drawPath(playerPath, color = HudCyan)

        // Live enemy blips mapped relative to player position
        for (blip in blips) {
            val bx = cx + blip.x * r * 0.84f
            // Enemy z is negative ahead of player -> plot UP from player chevron
            val by = py + blip.z * r * 1.15f
            val dx = bx - cx
            val dy = by - cy
            val dist = kotlin.math.hypot(dx, dy)
            val clampedX = if (dist > r - 3.dp.toPx()) cx + dx / dist * (r - 3.dp.toPx()) else bx
            val clampedY = if (dist > r - 3.dp.toPx()) cy + dy / dist * (r - 3.dp.toPx()) else by
            val p = Offset(clampedX, clampedY)

            if (blip.isBoss) {
                val s = 4.dp.toPx()
                val bossPath = Path().apply {
                    moveTo(p.x, p.y - s)
                    lineTo(p.x + s, p.y)
                    lineTo(p.x, p.y + s)
                    lineTo(p.x - s, p.y)
                    close()
                }
                drawPath(bossPath, color = HostileCrimson, style = Stroke(1.2.dp.toPx()))
                drawCircle(color = HostileCrimson, radius = 1.6.dp.toPx(), center = p)
            } else {
                drawCircle(color = HostileCrimson, radius = 2.1.dp.toPx(), center = p)
            }
        }
    }
}
