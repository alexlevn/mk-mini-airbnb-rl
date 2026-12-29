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
    lazy var healthRepository: any HealthRepository = RemoteHealthRepository(
        apiClient: apiClient
    )

    init(bundle: Bundle = .main) {
        guard let fallbackURL = URL(string: Self.defaultBaseURLString) else {
            preconditionFailure("Static fallback API base URL must always be valid.")
        }
        let configuredURL = bundle.object(forInfoDictionaryKey: "API_BASE_URL") as? String
        apiBaseURL = APIClient.parseBaseURL(configuredURL, fallback: fallbackURL)
    }
}
