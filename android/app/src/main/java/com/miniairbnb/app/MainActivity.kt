package com.miniairbnb.app

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import com.miniairbnb.app.ui.health.HealthRoute
import com.miniairbnb.app.ui.theme.MiniAirbnbTheme

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()

        val container = (application as MiniAirbnbApplication).container
        setContent {
            MiniAirbnbTheme {
                HealthRoute(
                    repository = container.healthRepository,
                    apiBaseUrl = container.apiBaseUrl
                )
            }
        }
    }
}
