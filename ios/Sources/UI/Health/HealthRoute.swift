import MiniAirbnbCore
import SwiftUI

struct HealthRoute: View {
    @State private var viewModel: HealthViewModel
    @State private var retryTrigger = 0

    private let apiEndpoint: String

    init(repository: any HealthRepository, apiBaseURLDisplay: String) {
        _viewModel = State(initialValue: HealthViewModel(repository: repository))
        apiEndpoint = "\(apiBaseURLDisplay)/health"
    }

    var body: some View {
        HealthScreen(
            state: viewModel.state,
            apiEndpoint: apiEndpoint,
            onRetry: {
                retryTrigger += 1
            }
        )
        .task(id: retryTrigger) {
            if retryTrigger == 0 {
                await viewModel.load()
            } else {
                await viewModel.onRetry()
            }
        }
    }
}
