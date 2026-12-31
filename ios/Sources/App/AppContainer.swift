import Foundation
import MiniAirbnbCore
import Observation

@MainActor
@Observable
final class AppContainer {
    private static let defaultBaseURLString = "http://127.0.0.1:23313"

    let apiBaseURL: URL

    @ObservationIgnored
    lazy var apiClient = APIClient(baseURL: apiBaseURL)

    @ObservationIgnored
    lazy var tokenStore: any TokenStore = KeychainTokenStore()

    @ObservationIgnored
    lazy var healthRepository: any HealthRepository = RemoteHealthRepository(
        apiClient: apiClient
    )

    @ObservationIgnored
    lazy var authRepository: any AuthRepository = RemoteAuthRepository(
        apiClient: apiClient,
        tokenStore: tokenStore
    )

    @ObservationIgnored
    lazy var profileRepository: any ProfileRepository = RemoteProfileRepository(
        apiClient: apiClient,
        tokenStore: tokenStore
    )

    @ObservationIgnored
    lazy var listingRepository: any ListingRepository = RemoteListingRepository(
        apiClient: apiClient,
        tokenStore: tokenStore
    )

    @ObservationIgnored
    lazy var calendarRepository: any CalendarRepository = RemoteCalendarRepository(
        apiClient: apiClient,
        tokenStore: tokenStore
    )

    @ObservationIgnored
    lazy var exploreRepository: any ExploreRepository = RemoteExploreRepository(
        apiClient: apiClient,
        tokenStore: tokenStore
    )

    @ObservationIgnored
    lazy var bookingRepository: any BookingRepository = RemoteBookingRepository(
        apiClient: apiClient,
        tokenStore: tokenStore
    )

    @ObservationIgnored
    lazy var hostBookingRepository: any HostBookingRepository = RemoteHostBookingRepository(
        apiClient: apiClient,
        tokenStore: tokenStore
    )

    @ObservationIgnored
    lazy var conversationRepository: any ConversationRepository = RemoteConversationRepository(
        apiClient: apiClient,
        tokenStore: tokenStore
    )

    @ObservationIgnored
    lazy var notificationRepository: any NotificationRepository = RemoteNotificationRepository(
        apiClient: apiClient,
        tokenStore: tokenStore
    )

    @ObservationIgnored
    lazy var favoriteRepository: any FavoriteRepository = RemoteFavoriteRepository(
        apiClient: apiClient,
        tokenStore: tokenStore
    )

    @ObservationIgnored
    lazy var reviewRepository: any ReviewRepository = RemoteReviewRepository(
        apiClient: apiClient,
        tokenStore: tokenStore
    )

    init(bundle: Bundle = .main) {
        guard let fallbackURL = URL(string: Self.defaultBaseURLString) else {
            preconditionFailure("Static fallback API base URL must always be valid.")
        }
        let configuredURL = bundle.object(forInfoDictionaryKey: "API_BASE_URL") as? String
        apiBaseURL = APIClient.parseBaseURL(configuredURL, fallback: fallbackURL)
    }
}
