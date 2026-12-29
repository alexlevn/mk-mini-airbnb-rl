import Foundation
import Observation

@MainActor
@Observable
public final class HostListingsViewModel {
    private enum RetryableAction {
        case loadListings
        case updateStatus(listingID: String, status: HostMutableListingStatus)
    }

    public private(set) var listings: [HostListing] = []
    public private(set) var isLoading = false
    public private(set) var hasLoaded = false
    public private(set) var updatingListingIDs: Set<String> = []
    public private(set) var bannerError: String?
    public private(set) var isNetworkError = false
    public private(set) var missingPublishFields: [String] = []
    public private(set) var infoMessage: String?

    private let repository: any ListingRepository
    private var lastAction: RetryableAction?
    // Monotonic tokens keep stale list fetches from reverting independent per-listing edits.
    private var latestListRequestID = 0
    private var latestLoadID = 0
    private var latestListingVersionByID: [String: Int] = [:]

    public init(repository: any ListingRepository) {
        self.repository = repository
    }

    public func resolveCoverURL(for listing: HostListing) -> URL? {
        repository.resolvePhotoURL(path: listing.coverPhoto?.url)
    }

    public func resolvePhotoURL(path: String?) -> URL? {
        repository.resolvePhotoURL(path: path)
    }

    public func clearBannerError() {
        bannerError = nil
        isNetworkError = false
        missingPublishFields = []
    }

    public func clearInfoMessage() {
        infoMessage = nil
    }

    public func upsertListing(_ listing: HostListing) {
        // Invalidate any in-flight list fetch or older status mutation for this listing.
        latestListRequestID += 1
        latestListingVersionByID[listing.id, default: 0] += 1
        applyUpsert(listing)
    }

    public func loadListings() async {
        guard !isLoading else {
            return
        }

        latestListRequestID += 1
        let requestID = latestListRequestID
        latestLoadID += 1
        let loadID = latestLoadID
        isLoading = true
        bannerError = nil
        isNetworkError = false
        missingPublishFields = []
        lastAction = .loadListings

        defer {
            if latestLoadID == loadID {
                isLoading = false
            }
        }

        do {
            let fetchedListings = try await repository.fetchHostListings()
            guard latestListRequestID == requestID else {
                return
            }
            listings = fetchedListings
            hasLoaded = true
            bannerError = nil
            isNetworkError = false
            missingPublishFields = []
            lastAction = nil
        } catch is CancellationError {
            return
        } catch let error as ListingError {
            guard latestListRequestID == requestID else {
                return
            }
            applyError(error)
        } catch {
            guard latestListRequestID == requestID else {
                return
            }
            bannerError = ListingError.invalidResponse.userMessage
            isNetworkError = false
            missingPublishFields = []
        }
    }

    public func updateStatus(
        listingID: String,
        to targetStatus: HostMutableListingStatus
    ) async {
        guard !updatingListingIDs.contains(listingID) else {
            return
        }

        if let existing = listings.first(where: { $0.id == listingID }),
            existing.status == targetStatus.listingStatus
        {
            return
        }

        latestListRequestID += 1
        latestListingVersionByID[listingID, default: 0] += 1
        let listingVersion = latestListingVersionByID[listingID, default: 0]
        updatingListingIDs.insert(listingID)
        bannerError = nil
        isNetworkError = false
        missingPublishFields = []
        infoMessage = nil
        lastAction = .updateStatus(listingID: listingID, status: targetStatus)

        defer {
            updatingListingIDs.remove(listingID)
        }

        do {
            let updatedListing = try await repository.updateHostListingStatus(
                id: listingID,
                status: targetStatus
            )
            guard latestListingVersionByID[listingID] == listingVersion else {
                return
            }
            latestListRequestID += 1
            applyUpsert(updatedListing)
            bannerError = nil
            isNetworkError = false
            missingPublishFields = []
            infoMessage = Self.statusUpdatedMessage(for: updatedListing.status)
            lastAction = nil
        } catch is CancellationError {
            return
        } catch let error as ListingError {
            guard latestListingVersionByID[listingID] == listingVersion else {
                return
            }
            applyError(error)
        } catch {
            guard latestListingVersionByID[listingID] == listingVersion else {
                return
            }
            bannerError = ListingError.invalidResponse.userMessage
            isNetworkError = false
            missingPublishFields = []
        }
    }

    private func applyUpsert(_ listing: HostListing) {
        if let existingIndex = listings.firstIndex(where: { $0.id == listing.id }) {
            let existing = listings[existingIndex]
            if listing.updatedAt > existing.updatedAt {
                listings.remove(at: existingIndex)
                listings.insert(listing, at: 0)
            } else {
                listings[existingIndex] = listing
            }
        } else {
            listings.insert(listing, at: 0)
        }
        hasLoaded = true
    }

    public func retryLastAction() async {
        guard !isLoading, updatingListingIDs.isEmpty, let action = lastAction else {
            return
        }

        switch action {
        case .loadListings:
            await loadListings()
        case .updateStatus(let listingID, let status):
            await updateStatus(listingID: listingID, to: status)
        }
    }

    private func applyError(_ error: ListingError) {
        switch error {
        case .networkUnavailable:
            bannerError = error.userMessage
            isNetworkError = true
            missingPublishFields = []
        case .serverError(let statusCode, _, let message, _, let missingFields):
            bannerError = message
            isNetworkError = false
            missingPublishFields = missingFields
            // Do not retain non-retryable 4xx requests.
            if statusCode < 500 {
                lastAction = nil
            }
        case .invalidResponse:
            bannerError = error.userMessage
            isNetworkError = false
            missingPublishFields = []
        }
    }

    private static func statusUpdatedMessage(for status: ListingStatus) -> String {
        switch status {
        case .published:
            return "Listing published."
        case .unlisted:
            return "Listing unlisted."
        case .draft:
            return "Listing moved to draft."
        case .suspended:
            return "Listing status updated."
        }
    }
}
