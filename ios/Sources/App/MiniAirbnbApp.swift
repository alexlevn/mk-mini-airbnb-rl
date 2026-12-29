import SwiftUI

@main
struct MiniAirbnbApp: App {
    @State private var container = AppContainer()

    var body: some Scene {
        WindowGroup {
            HealthRoute(
                repository: container.healthRepository,
                apiBaseURLDisplay: container.apiBaseURL.absoluteString
            )
            .environment(container)
        }
    }
}
