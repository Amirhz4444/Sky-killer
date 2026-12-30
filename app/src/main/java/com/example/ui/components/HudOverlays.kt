package com.example.ui.components

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.spring
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.OpenInNew
import androidx.compose.material.icons.automirrored.filled.VolumeOff
import androidx.compose.material.icons.automirrored.filled.VolumeUp
import androidx.compose.material.icons.filled.EmojiEvents
import androidx.compose.material.icons.filled.FlightTakeoff
import androidx.compose.material.icons.filled.Pause
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Replay
import androidx.compose.material.icons.filled.Shield
import androidx.compose.material.icons.filled.WbSunny
import androidx.compose.material.icons.filled.DarkMode
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.R
import com.example.game.ArenaTheme
import com.example.game.GameUiState
import com.example.game.HudTelemetry
import com.example.game.JetClass
import com.example.game.WaveBannerState
import com.example.ui.theme.AfterburnerAmber
import com.example.ui.theme.CockpitBorder
import com.example.ui.theme.CockpitDeep
import com.example.ui.theme.CockpitSurface
import com.example.ui.theme.CockpitVoid
import com.example.ui.theme.HostileCrimson
import com.example.ui.theme.HudCyan
import com.example.ui.theme.OrbitronFontFamily
import com.example.ui.theme.ShieldEmerald
import com.example.ui.theme.SolarGold
import com.example.ui.theme.TextPrimary
import com.example.ui.theme.TextSecondary

@Composable
fun TopFlightHud(
    telemetry: HudTelemetry,
    muted: Boolean,
    onPause: () -> Unit,
    onToggleMute: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Column(
        modifier = modifier
            .fillMaxWidth()
            .padding(horizontal = 14.dp, vertical = 6.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            // Hull & Shield gauges + Speed/Alt
            Surface(
                color = CockpitSurface,
                shape = RoundedCornerShape(14.dp),
                modifier = Modifier.border(1.dp, CockpitBorder, RoundedCornerShape(14.dp)),
            ) {
                Column(
                    modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp),
                    verticalArrangement = Arrangement.spacedBy(5.dp),
                ) {
                    MeterBar(
                        label = stringResource(R.string.label_hull),
                        ratio = telemetry.hull.toFloat() / telemetry.maxHull.toFloat(),
                        color = if (telemetry.hull > 35) ShieldEmerald else HostileCrimson,
                        width = 110.dp,
                    )
                    MeterBar(
                        label = stringResource(R.string.label_shield),
                        ratio = telemetry.shield.toFloat() / telemetry.maxShield.toFloat(),
                        color = HudCyan,
                        width = 110.dp,
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        Text(
                            text = "${telemetry.speedKmh} KM/H",
                            style = MaterialTheme.typography.labelSmall.copy(fontSize = 9.sp),
                            color = AfterburnerAmber,
                        )
                        Text(
                            text = "${telemetry.altitudeM}M",
                            style = MaterialTheme.typography.labelSmall.copy(fontSize = 9.sp),
                            color = TextSecondary,
                        )
                    }
                }
            }

            // Score + Combo + Wave center pill
            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                Surface(
                    color = CockpitSurface,
                    shape = RoundedCornerShape(14.dp),
                    modifier = Modifier.border(1.dp, CockpitBorder, RoundedCornerShape(14.dp)),
                ) {
                    Column(
                        modifier = Modifier.padding(horizontal = 14.dp, vertical = 6.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                    ) {
                        Text(
                            text = telemetry.score.toString(),
                            style = MaterialTheme.typography.titleLarge.copy(
                                fontFamily = OrbitronFontFamily,
                                fontSize = 20.sp,
                            ),
                            color = SolarGold,
                        )
                        Row(
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text(
                                text = "${stringResource(R.string.label_wave)} ${telemetry.wave}",
                                style = MaterialTheme.typography.labelMedium,
                                color = HudCyan,
                            )
                            if (telemetry.combo > 1) {
                                Text(
                                    text = "x${telemetry.combo}",
                                    style = MaterialTheme.typography.labelSmall,
                                    color = AfterburnerAmber,
                                )
                            }
                        }
                    }
                }
            }

            // Pause & Mute controls (48dp default IconButton targets)
            Row(
                horizontalArrangement = Arrangement.spacedBy(2.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                IconButton(
                    onClick = onToggleMute,
                    modifier = Modifier
                        .clip(CircleShape)
                        .background(CockpitSurface)
                        .testTag("btn_mute"),
                ) {
                    Icon(
                        imageVector = if (muted) Icons.AutoMirrored.Filled.VolumeOff else Icons.AutoMirrored.Filled.VolumeUp,
                        contentDescription = stringResource(if (muted) R.string.cd_sound_off else R.string.cd_sound_on),
                        tint = if (muted) TextSecondary else HudCyan,
                        modifier = Modifier.size(22.dp),
                    )
                }
                IconButton(
                    onClick = onPause,
                    modifier = Modifier
                        .clip(CircleShape)
                        .background(CockpitSurface)
                        .testTag("btn_pause"),
                ) {
                    Icon(
                        imageVector = Icons.Filled.Pause,
                        contentDescription = stringResource(R.string.cd_pause),
                        tint = TextPrimary,
                        modifier = Modifier.size(22.dp),
                    )
                }
            }
        }

        // Boss health bar when active
        AnimatedVisibility(
            visible = telemetry.bossActive,
            enter = fadeIn() + slideInVertically(),
            exit = fadeOut() + slideOutVertically(),
        ) {
            Surface(
                color = CockpitSurface,
                shape = RoundedCornerShape(10.dp),
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 24.dp)
                    .border(1.dp, HostileCrimson.copy(alpha = 0.7f), RoundedCornerShape(10.dp)),
            ) {
                Column(
                    modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    Text(
                        text = stringResource(R.string.boss_incoming),
                        style = MaterialTheme.typography.labelMedium,
                        color = HostileCrimson,
                    )
                    Spacer(Modifier.height(4.dp))
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(7.dp)
                            .clip(RoundedCornerShape(4.dp))
                            .background(Color.White.copy(alpha = 0.14f)),
                    ) {
                        Box(
                            modifier = Modifier
                                .fillMaxWidth(telemetry.bossHpRatio)
                                .height(7.dp)
                                .clip(RoundedCornerShape(4.dp))
                                .background(
                                    Brush.horizontalGradient(
                                        listOf(HostileCrimson, AfterburnerAmber)
                                    )
                                ),
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun MeterBar(
    label: String,
    ratio: Float,
    color: Color,
    width: androidx.compose.ui.unit.Dp,
) {
    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Text(
            text = label,
            style = MaterialTheme.typography.labelMedium.copy(fontSize = 10.sp),
            color = TextSecondary,
            modifier = Modifier.width(26.dp),
        )
        Box(
            modifier = Modifier
                .width(width)
                .height(6.dp)
                .clip(RoundedCornerShape(3.dp))
                .background(Color.White.copy(alpha = 0.14f)),
        ) {
            Box(
                modifier = Modifier
                    .fillMaxWidth(ratio.coerceIn(0f, 1f))
                    .height(6.dp)
                    .clip(RoundedCornerShape(3.dp))
                    .background(color),
            )
        }
    }
}

@Composable
fun WaveBanner(
    banner: WaveBannerState?,
    modifier: Modifier = Modifier,
) {
    AnimatedVisibility(
        visible = banner != null,
        enter = fadeIn() + slideInVertically(animationSpec = spring()),
        exit = fadeOut() + slideOutVertically(),
        modifier = modifier,
    ) {
        banner?.let {
            val accent = if (it.isBoss) HostileCrimson else HudCyan
            Box(
                modifier = Modifier
                    .background(CockpitVoid.copy(alpha = 0.42f), RoundedCornerShape(4.dp))
                    .border(1.dp, accent.copy(alpha = 0.72f), RoundedCornerShape(4.dp))
                    .padding(horizontal = 16.dp, vertical = 6.dp),
            ) {
                Text(
                    text = if (it.isBoss) "HOSTILE LEADER" else "WAVE ${it.wave.toString().padStart(2, '0')}",
                    style = MaterialTheme.typography.labelSmall.copy(
                        fontFamily = OrbitronFontFamily,
                        fontSize = 11.sp,
                        letterSpacing = 2.sp,
                    ),
                    color = accent,
                )
            }
        }
    }
}

@Composable
fun MainMenuOverlay(
    state: GameUiState,
    onSelectJet: (JetClass) -> Unit,
    onSelectArena: (ArenaTheme) -> Unit,
    onStart: () -> Unit,
    onToggleMute: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val uriHandler = LocalUriHandler.current
    val instagramUrl = stringResource(R.string.credit_instagram_url)

    Box(
        modifier = modifier
            .fillMaxSize()
            .background(
                Brush.verticalGradient(
                    colors = listOf(
                        CockpitVoid.copy(alpha = 0.45f),
                        Color.Transparent,
                        CockpitVoid.copy(alpha = 0.82f),
                    )
                )
            ),
    ) {
        Box(
            modifier = Modifier
                .fillMaxSize()
                .windowInsetsPadding(WindowInsets.safeDrawing),
        ) {
        // Sound toggle top-end
        IconButton(
            onClick = onToggleMute,
            modifier = Modifier
                .align(Alignment.TopEnd)
                .padding(16.dp)
                .clip(CircleShape)
                .background(CockpitSurface)
                .testTag("menu_btn_mute"),
        ) {
            Icon(
                imageVector = if (state.muted) Icons.AutoMirrored.Filled.VolumeOff else Icons.AutoMirrored.Filled.VolumeUp,
                contentDescription = stringResource(if (state.muted) R.string.cd_sound_off else R.string.cd_sound_on),
                tint = HudCyan,
            )
        }

        // Top Title Header floating over live 3D jet
        Column(
            modifier = Modifier
                .align(Alignment.TopCenter)
                .padding(top = 40.dp, start = 20.dp, end = 20.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Surface(
                color = HudCyan.copy(alpha = 0.14f),
                shape = RoundedCornerShape(50),
                modifier = Modifier.border(1.dp, HudCyan.copy(alpha = 0.6f), RoundedCornerShape(50)),
            ) {
                Text(
                    text = stringResource(R.string.engine_badge),
                    style = MaterialTheme.typography.labelSmall,
                    color = HudCyan,
                    modifier = Modifier.padding(horizontal = 14.dp, vertical = 5.dp),
                )
            }
            Spacer(Modifier.height(10.dp))
            Text(
                text = stringResource(R.string.app_name),
                style = MaterialTheme.typography.displayLarge.copy(fontSize = 44.sp),
                color = TextPrimary,
                textAlign = TextAlign.Center,
            )
            Text(
                text = stringResource(R.string.tagline),
                style = MaterialTheme.typography.bodyLarge,
                color = TextSecondary,
                textAlign = TextAlign.Center,
            )
            if (state.bestScore > 0) {
                Spacer(Modifier.height(10.dp))
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    modifier = Modifier
                        .clip(RoundedCornerShape(50))
                        .background(CockpitSurface)
                        .border(1.dp, SolarGold.copy(alpha = 0.55f), RoundedCornerShape(50))
                        .padding(horizontal = 14.dp, vertical = 5.dp),
                ) {
                    Icon(
                        imageVector = Icons.Filled.EmojiEvents,
                        contentDescription = null,
                        tint = SolarGold,
                        modifier = Modifier.size(16.dp),
                    )
                    Text(
                        text = "${stringResource(R.string.label_best_score)}: ${state.bestScore}",
                        style = MaterialTheme.typography.labelMedium,
                        color = SolarGold,
                    )
                }
            }
        }

        // Bottom sleek selector & PLAY CTA
        Column(
            modifier = Modifier
                .align(Alignment.BottomCenter)
                .widthIn(max = 520.dp)
                .fillMaxWidth()
                .padding(horizontal = 20.dp, vertical = 14.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            // Jet Class selector row
            Column(
                modifier = Modifier.fillMaxWidth(),
                verticalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                Text(
                    text = stringResource(R.string.label_jet_title),
                    style = MaterialTheme.typography.labelMedium,
                    color = TextSecondary,
                )
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    JetSelectChip(
                        title = stringResource(R.string.jet_falcon),
                        accent = HudCyan,
                        selected = state.selectedJet == JetClass.FALCON,
                        testTag = "chip_jet_falcon",
                        onClick = { onSelectJet(JetClass.FALCON) },
                        modifier = Modifier.weight(1f),
                    )
                    JetSelectChip(
                        title = stringResource(R.string.jet_thunder),
                        accent = AfterburnerAmber,
                        selected = state.selectedJet == JetClass.THUNDER,
                        testTag = "chip_jet_thunder",
                        onClick = { onSelectJet(JetClass.THUNDER) },
                        modifier = Modifier.weight(1f),
                    )
                    JetSelectChip(
                        title = stringResource(R.string.jet_phantom),
                        accent = HostileCrimson,
                        selected = state.selectedJet == JetClass.PHANTOM,
                        testTag = "chip_jet_phantom",
                        onClick = { onSelectJet(JetClass.PHANTOM) },
                        modifier = Modifier.weight(1f),
                    )
                }
            }

            // Arena theme selector row
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                ArenaChip(
                    title = stringResource(R.string.arena_canyon),
                    icon = Icons.Filled.WbSunny,
                    selected = state.selectedArena == ArenaTheme.CANYON,
                    accent = AfterburnerAmber,
                    testTag = "chip_arena_canyon",
                    onClick = { onSelectArena(ArenaTheme.CANYON) },
                    modifier = Modifier.weight(1f),
                )
                ArenaChip(
                    title = stringResource(R.string.arena_night),
                    icon = Icons.Filled.DarkMode,
                    selected = state.selectedArena == ArenaTheme.NIGHT,
                    accent = HudCyan,
                    testTag = "chip_arena_night",
                    onClick = { onSelectArena(ArenaTheme.NIGHT) },
                    modifier = Modifier.weight(1f),
                )
            }

            Button(
                onClick = onStart,
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(min = 56.dp)
                    .testTag("btn_play"),
                shape = RoundedCornerShape(16.dp),
                colors = ButtonDefaults.buttonColors(
                    containerColor = HudCyan,
                    contentColor = CockpitVoid,
                ),
            ) {
                Icon(
                    imageVector = Icons.Filled.FlightTakeoff,
                    contentDescription = null,
                    modifier = Modifier.size(22.dp),
                )
                Spacer(Modifier.width(10.dp))
                Text(
                    text = stringResource(R.string.btn_play),
                    style = MaterialTheme.typography.titleLarge.copy(fontWeight = FontWeight.Bold),
                )
            }

            Text(
                text = stringResource(R.string.hint_controls),
                style = MaterialTheme.typography.bodyMedium.copy(fontSize = 11.sp),
                color = TextSecondary.copy(alpha = 0.8f),
                textAlign = TextAlign.Center,
            )

            // Framed clickable developer credit linking to Instagram
            Surface(
                color = CockpitSurface,
                shape = RoundedCornerShape(10.dp),
                modifier = Modifier
                    .heightIn(min = 48.dp)
                    .border(
                        width = 1.dp,
                        color = HudCyan.copy(alpha = 0.45f),
                        shape = RoundedCornerShape(10.dp),
                    )
                    .clip(RoundedCornerShape(10.dp))
                    .clickable {
                        runCatching { uriHandler.openUri(instagramUrl) }
                    }
                    .testTag("menu_credit_instagram"),
            ) {
                Row(
                    modifier = Modifier.padding(horizontal = 14.dp, vertical = 10.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Text(
                        text = stringResource(R.string.credit_guardian_owl),
                        style = MaterialTheme.typography.labelMedium.copy(
                            fontWeight = FontWeight.SemiBold,
                        ),
                        color = TextPrimary,
                        textAlign = TextAlign.Center,
                    )
                    Icon(
                        imageVector = Icons.AutoMirrored.Filled.OpenInNew,
                        contentDescription = stringResource(R.string.cd_open_instagram),
                        tint = HudCyan,
                        modifier = Modifier.size(14.dp),
                    )
                }
            }
        }
        }
    }
}

@Composable
private fun JetSelectChip(
    title: String,
    accent: Color,
    selected: Boolean,
    testTag: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Surface(
        color = if (selected) accent.copy(alpha = 0.22f) else CockpitSurface,
        shape = RoundedCornerShape(12.dp),
        modifier = modifier
            .heightIn(min = 48.dp)
            .border(
                width = if (selected) 1.5.dp else 1.dp,
                color = if (selected) accent else Color.White.copy(alpha = 0.16f),
                shape = RoundedCornerShape(12.dp),
            )
            .clip(RoundedCornerShape(12.dp))
            .clickable(onClick = onClick)
            .testTag(testTag),
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 10.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.Center,
        ) {
            Box(
                modifier = Modifier
                    .size(8.dp)
                    .clip(CircleShape)
                    .background(accent),
            )
            Spacer(Modifier.width(6.dp))
            Text(
                text = title,
                style = MaterialTheme.typography.labelLarge,
                color = if (selected) TextPrimary else TextSecondary,
                maxLines = 1,
            )
        }
    }
}

@Composable
private fun ArenaChip(
    title: String,
    icon: androidx.compose.ui.graphics.vector.ImageVector,
    selected: Boolean,
    accent: Color,
    testTag: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Surface(
        color = if (selected) accent.copy(alpha = 0.22f) else CockpitSurface,
        shape = RoundedCornerShape(12.dp),
        modifier = modifier
            .heightIn(min = 48.dp)
            .border(
                width = if (selected) 1.5.dp else 1.dp,
                color = if (selected) accent else Color.White.copy(alpha = 0.16f),
                shape = RoundedCornerShape(12.dp),
            )
            .clip(RoundedCornerShape(12.dp))
            .clickable(onClick = onClick)
            .testTag(testTag),
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.Center,
        ) {
            Icon(
                imageVector = icon,
                contentDescription = null,
                tint = if (selected) accent else TextSecondary,
                modifier = Modifier.size(18.dp),
            )
            Spacer(Modifier.width(6.dp))
            Text(
                text = title,
                style = MaterialTheme.typography.labelLarge,
                color = if (selected) TextPrimary else TextSecondary,
                maxLines = 1,
            )
        }
    }
}

@Composable
fun PauseOverlay(
    onResume: () -> Unit,
    onRestart: () -> Unit,
    onMenu: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Box(
        modifier = modifier
            .fillMaxSize()
            .background(CockpitVoid.copy(alpha = 0.68f)),
        contentAlignment = Alignment.Center,
    ) {
        Surface(
            color = CockpitDeep,
            shape = RoundedCornerShape(22.dp),
            modifier = Modifier
                .widthIn(max = 340.dp)
                .fillMaxWidth(0.86f)
                .border(1.5.dp, CockpitBorder, RoundedCornerShape(22.dp)),
        ) {
            Column(
                modifier = Modifier.padding(24.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                Text(
                    text = stringResource(R.string.paused_title),
                    style = MaterialTheme.typography.headlineMedium,
                    color = TextPrimary,
                )
                Spacer(Modifier.height(4.dp))
                Button(
                    onClick = onResume,
                    modifier = Modifier
                        .fillMaxWidth()
                        .heightIn(min = 50.dp)
                        .testTag("btn_resume"),
                    colors = ButtonDefaults.buttonColors(
                        containerColor = HudCyan,
                        contentColor = CockpitVoid,
                    ),
                ) {
                    Icon(Icons.Filled.PlayArrow, contentDescription = null)
                    Spacer(Modifier.width(8.dp))
                    Text(stringResource(R.string.btn_resume), style = MaterialTheme.typography.labelLarge)
                }
                OutlinedButton(
                    onClick = onRestart,
                    modifier = Modifier
                        .fillMaxWidth()
                        .heightIn(min = 48.dp)
                        .testTag("btn_pause_restart"),
                ) {
                    Icon(Icons.Filled.Replay, contentDescription = null)
                    Spacer(Modifier.width(8.dp))
                    Text(stringResource(R.string.btn_restart), style = MaterialTheme.typography.labelLarge)
                }
                OutlinedButton(
                    onClick = onMenu,
                    modifier = Modifier
                        .fillMaxWidth()
                        .heightIn(min = 48.dp)
                        .testTag("btn_pause_menu"),
                ) {
                    Text(stringResource(R.string.btn_main_menu), style = MaterialTheme.typography.labelLarge)
                }
            }
        }
    }
}

@Composable
fun GameOverOverlay(
    state: GameUiState,
    onRestart: () -> Unit,
    onMenu: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Box(
        modifier = modifier
            .fillMaxSize()
            .background(CockpitVoid.copy(alpha = 0.72f)),
        contentAlignment = Alignment.Center,
    ) {
        Surface(
            color = CockpitDeep,
            shape = RoundedCornerShape(22.dp),
            modifier = Modifier
                .widthIn(max = 360.dp)
                .fillMaxWidth(0.88f)
                .border(1.5.dp, HostileCrimson.copy(alpha = 0.7f), RoundedCornerShape(22.dp)),
        ) {
            Column(
                modifier = Modifier.padding(24.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                Icon(
                    imageVector = Icons.Filled.Shield,
                    contentDescription = null,
                    tint = HostileCrimson,
                    modifier = Modifier.size(34.dp),
                )
                Text(
                    text = stringResource(R.string.gameover_title),
                    style = MaterialTheme.typography.headlineMedium,
                    color = HostileCrimson,
                )
                if (state.isNewRecord) {
                    Surface(
                        color = SolarGold.copy(alpha = 0.18f),
                        shape = RoundedCornerShape(50),
                    ) {
                        Text(
                            text = stringResource(R.string.label_new_record),
                            style = MaterialTheme.typography.labelLarge,
                            color = SolarGold,
                            modifier = Modifier.padding(horizontal = 14.dp, vertical = 4.dp),
                        )
                    }
                }
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(14.dp))
                        .background(CockpitVoid.copy(alpha = 0.65f))
                        .padding(vertical = 14.dp),
                    horizontalArrangement = Arrangement.SpaceEvenly,
                ) {
                    StatCell(stringResource(R.string.label_score), state.telemetry.score.toString(), SolarGold)
                    StatCell(stringResource(R.string.label_wave), state.telemetry.wave.toString(), HudCyan)
                    StatCell(stringResource(R.string.label_kills), state.telemetry.kills.toString(), AfterburnerAmber)
                }
                Text(
                    text = "${stringResource(R.string.label_best_score)}: ${state.bestScore}",
                    style = MaterialTheme.typography.bodyMedium,
                    color = TextSecondary,
                )
                Button(
                    onClick = onRestart,
                    modifier = Modifier
                        .fillMaxWidth()
                        .heightIn(min = 52.dp)
                        .testTag("btn_retry"),
                    colors = ButtonDefaults.buttonColors(
                        containerColor = HudCyan,
                        contentColor = CockpitVoid,
                    ),
                ) {
                    Icon(Icons.Filled.Replay, contentDescription = null)
                    Spacer(Modifier.width(8.dp))
                    Text(stringResource(R.string.btn_restart), style = MaterialTheme.typography.titleMedium)
                }
                OutlinedButton(
                    onClick = onMenu,
                    modifier = Modifier
                        .fillMaxWidth()
                        .heightIn(min = 48.dp)
                        .testTag("btn_gameover_menu"),
                ) {
                    Text(stringResource(R.string.btn_main_menu), style = MaterialTheme.typography.labelLarge)
                }
            }
        }
    }
}

@Composable
private fun StatCell(label: String, value: String, color: Color) {
    Column(horizontalAlignment = Alignment.CenterHorizontally) {
        Text(
            text = value,
            style = MaterialTheme.typography.titleLarge.copy(
                fontFamily = OrbitronFontFamily,
                fontSize = 20.sp,
            ),
            color = color,
        )
        Text(
            text = label,
            style = MaterialTheme.typography.labelMedium,
            color = TextSecondary,
        )
    }
}
