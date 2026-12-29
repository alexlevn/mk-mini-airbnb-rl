import SwiftUI

@main
struct MiniAirbnbApp: App {
    @State private var container = AppContainer()

    var body: some Scene {
        WindowGroup {
            AuthRoute(
                authRepository: container.authRepository,
                healthRepository: container.healthRepository,
                apiBaseURLDisplay: container.apiBaseURL.absoluteString
            )
            .environment(container)
        }
    }
}
