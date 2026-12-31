import SwiftUI

@main
struct MiniAirbnbApp: App {
    @State private var container = AppContainer()

    var body: some Scene {
        WindowGroup {
            AuthRoute(
                authRepository: container.authRepository,
                profileRepository: container.profileRepository,
                listingRepository: container.listingRepository,
                calendarRepository: container.calendarRepository,
                exploreRepository: container.exploreRepository,
                bookingRepository: container.bookingRepository,
                hostBookingRepository: container.hostBookingRepository,
                conversationRepository: container.conversationRepository,
                notificationRepository: container.notificationRepository,
                favoriteRepository: container.favoriteRepository,
                reviewRepository: container.reviewRepository,
                healthRepository: container.healthRepository,
                apiBaseURLDisplay: container.apiBaseURL.absoluteString
            )
            .environment(container)
        }
    }
}
