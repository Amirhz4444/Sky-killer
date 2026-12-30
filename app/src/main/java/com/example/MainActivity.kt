package com.example

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.example.game.GamePhase
import com.example.game.GameViewModel
import com.example.game.ThreeJsGameView
import com.example.ui.components.ActionControlsCluster
import com.example.ui.components.FlightHudOverlay
import com.example.ui.components.FlightJoystick
import com.example.ui.components.GameOverOverlay
import com.example.ui.components.MainMenuOverlay
import com.example.ui.components.PauseOverlay
import com.example.ui.components.WaveBanner
import com.example.ui.theme.AsemanTheme

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.dark(android.graphics.Color.TRANSPARENT),
            navigationBarStyle = SystemBarStyle.dark(android.graphics.Color.TRANSPARENT),
        )
        setContent {
            AsemanTheme {
                AsemanGameScreen()
            }
        }
    }
}

@Composable
private fun AsemanGameScreen(
    viewModel: GameViewModel = viewModel(),
) {
    val state by viewModel.uiState.collectAsStateWithLifecycle()

    BackHandler(enabled = state.phase != GamePhase.MENU) {
        when (state.phase) {
            GamePhase.PLAYING -> viewModel.pauseGame()
            GamePhase.PAUSED -> viewModel.resumeGame()
            GamePhase.GAME_OVER -> viewModel.returnToMenu()
            GamePhase.MENU -> Unit
        }
    }

    Box(modifier = Modifier.fillMaxSize()) {
        // Full-bleed edge-to-edge Three.js 3D WebGL viewport
        ThreeJsGameView(
            viewModel = viewModel,
            modifier = Modifier.fillMaxSize(),
        )

        // Active Minimal AAA Flight HUD & Ergonomic Thumb Controls
        if (state.phase == GamePhase.PLAYING) {
            FlightHudOverlay(
                telemetry = state.telemetry,
                muted = state.muted,
                onPause = viewModel::pauseGame,
                onToggleMute = viewModel::toggleMute,
                modifier = Modifier
                    .fillMaxSize()
                    .windowInsetsPadding(WindowInsets.safeDrawing),
            )

            WaveBanner(
                banner = state.waveBanner,
                modifier = Modifier
                    .align(Alignment.TopCenter)
                    .windowInsetsPadding(WindowInsets.safeDrawing)
                    .padding(top = 60.dp),
            )

            // Keep left-thumb joystick / right-thumb action buttons consistent in LTR & RTL
            CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
                Row(
                    modifier = Modifier
                        .align(Alignment.BottomCenter)
                        .fillMaxWidth()
                        .navigationBarsPadding()
                        .padding(horizontal = 20.dp, vertical = 18.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.Bottom,
                ) {
                    FlightJoystick(
                        onInputChanged = viewModel::setJoystickInput,
                    )
                    ActionControlsCluster(
                        telemetry = state.telemetry,
                        onMissile = viewModel::fireMissile,
                        onBoostChange = viewModel::setBoost,
                        onRoll = viewModel::triggerBarrelRoll,
                        onToggleAutoFire = viewModel::toggleAutoFire,
                    )
                }
            }
        }

        // Translucent Menu floating directly over the live animated 3D canyon flythrough
        if (state.phase == GamePhase.MENU) {
            MainMenuOverlay(
                state = state,
                onSelectJet = viewModel::selectJet,
                onSelectArena = viewModel::selectArena,
                onStart = viewModel::startGame,
                onToggleMute = viewModel::toggleMute,
                modifier = Modifier.fillMaxSize(),
            )
        }

        if (state.phase == GamePhase.PAUSED) {
            PauseOverlay(
                onResume = viewModel::resumeGame,
                onRestart = viewModel::startGame,
                onMenu = viewModel::returnToMenu,
                modifier = Modifier.fillMaxSize(),
            )
        }

        if (state.phase == GamePhase.GAME_OVER) {
            GameOverOverlay(
                state = state,
                onRestart = viewModel::startGame,
                onMenu = viewModel::returnToMenu,
                modifier = Modifier.fillMaxSize(),
            )
        }
    }
}
