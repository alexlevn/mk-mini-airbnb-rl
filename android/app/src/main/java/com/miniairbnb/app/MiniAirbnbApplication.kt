package com.miniairbnb.app

import android.app.Application

class MiniAirbnbApplication : Application() {
    // Keep startup lightweight by deferring network and repository setup until first read.
    val container: AppContainer by lazy { AppContainer(context = applicationContext) }
}
