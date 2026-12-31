import Foundation
import Observation

@MainActor
@Observable
public final class WishlistViewModel {
    public private(set) var favorites: [FavoriteItem] = []
    public private(set) var favoriteIDs: Set<String> = []
    public private(set) var togglingListingIDs: Set<String> = []
    public private(set) var isLoading = false
    public private(set) var hasLoaded = false
    public private(set) var bannerError: String?
    public private(set) var isNetworkError = false
    public private(set) var isUnauthorized = false

    public var canRetry: Bool {
        bannerError != nil
            && lastFailedAction != nil
            && !isLoading
            && togglingListingIDs.isEmpty
    }

    private enum FailedAction: Equatable {
        case load
        case setFavorite(listingID: String, isFavorited: Bool)
    }

    private let repository: any FavoriteRepository
    private var latestLoadRequestID = 0
    private var activeLoadCount = 0
    private var lastFailedAction: FailedAction?

    public init(repository: any FavoriteRepository) {
        self.repository = repository
    }

    public func resolveMediaURL(path: String?) -> URL? {
        repository.resolveMediaURL(path: path)
    }

    public func clearError() {
        bannerError = nil
        isNetworkError = false
        lastFailedAction = nil
    }

    public func isFavorited(listingID: String) -> Bool {
        favoriteIDs.contains(listingID)
    }

    public func isToggling(listingID: String) -> Bool {
        togglingListingIDs.contains(listingID)
    }

    public func loadInitialIfNeeded() async {
        guard !hasLoaded, !isLoading else {
            return
        }
        await loadFavorites()
    }

    public func refresh() async {
        await loadFavorites()
    }

    public func syncKnownStates(from listings: [PublicListingSummary]) {
        for listing in listings {
            syncKnownState(listingID: listing.id, isFavorited: listing.isFavorited)
            if listing.isFavorited,
                !togglingListingIDs.contains(listing.id),
                let index = favorites.firstIndex(where: { $0.listing.id == listing.id })
            {
                let existing = favorites[index]
                favorites[index] = FavoriteItem(
                    listing: listing,
                    favoritedAt: existing.favoritedAt
                )
            }
        }
    }

    public func syncKnownState(listingID: String, isFavorited: Bool) {
        // Avoid clobbering an in-flight toggle with an older listing payload.
        guard !togglingListingIDs.contains(listingID) else {
            return
        }
        if isFavorited {
            favoriteIDs.insert(listingID)
        } else {
            favoriteIDs.remove(listingID)
            favorites.removeAll { $0.listing.id == listingID }
        }
    }

    @discardableResult
    public func toggleFavorite(listingID: String) async -> Bool {
        let trimmedID = listingID.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmedID.isEmpty, !togglingListingIDs.contains(trimmedID) else {
            return false
        }

        let targetFavorited = !favoriteIDs.contains(trimmedID)
        return await performSetFavorite(listingID: trimmedID, targetFavorited: targetFavorited)
    }

    public func retry() async {
        guard !isLoading,
            togglingListingIDs.isEmpty,
            let action = lastFailedAction
        else {
            return
        }

        switch action {
        case .load:
            await loadFavorites()
        case .setFavorite(let listingID, let isFavorited):
            _ = await performSetFavorite(listingID: listingID, targetFavorited: isFavorited)
        }
    }

    private func loadFavorites() async {
        latestLoadRequestID += 1
        let requestID = latestLoadRequestID

        activeLoadCount += 1
        isLoading = true
        isUnauthorized = false
        bannerError = nil
        isNetworkError = false
        lastFailedAction = nil

        defer {
            activeLoadCount -= 1
            isLoading = activeLoadCount > 0
        }

        do {
            let items = try await repository.fetchFavorites()
            guard !Task.isCancelled, latestLoadRequestID == requestID else {
                return
            }

            let sorted = Self.sortFavorites(items)
            favorites = sorted
            favoriteIDs = Set(sorted.map(\.listing.id))
            hasLoaded = true
            isUnauthorized = false
            bannerError = nil
            isNetworkError = false
            lastFailedAction = nil
        } catch is CancellationError {
            return
        } catch let urlError as URLError where urlError.code == .cancelled {
            return
        } catch let error as FavoriteError {
            guard !Task.isCancelled, latestLoadRequestID == requestID else {
                return
            }
            applyError(error, failedAction: .load)
        } catch {
            guard !Task.isCancelled, latestLoadRequestID == requestID else {
                return
            }
            applyError(.unexpected(), failedAction: .load)
        }
    }

    private func performSetFavorite(
        listingID: String,
        targetFavorited: Bool
    ) async -> Bool {
        guard !togglingListingIDs.contains(listingID) else {
            return false
        }

        // Invalidate older in-flight list fetches so they cannot overwrite this mutation.
        latestLoadRequestID += 1
        togglingListingIDs.insert(listingID)
        bannerError = nil
        isNetworkError = false
        lastFailedAction = nil

        defer {
            togglingListingIDs.remove(listingID)
        }

        do {
            if targetFavorited {
                let response = try await repository.addFavorite(listingID: listingID)
                guard !Task.isCancelled else {
                    return false
                }
                latestLoadRequestID += 1
                if response.isFavorited {
                    favoriteIDs.insert(response.favorite.listing.id)
                    upsertFavorite(response.favorite)
                } else {
                    favoriteIDs.remove(listingID)
                    favorites.removeAll { $0.listing.id == listingID }
                }
            } else {
                let response = try await repository.removeFavorite(listingID: listingID)
                guard !Task.isCancelled else {
                    return false
                }
                latestLoadRequestID += 1
                if response.isFavorited {
                    favoriteIDs.insert(response.listingID)
                } else {
                    favoriteIDs.remove(response.listingID)
                    favorites.removeAll { $0.listing.id == response.listingID }
                }
            }

            isUnauthorized = false
            bannerError = nil
            isNetworkError = false
            lastFailedAction = nil
            return true
        } catch is CancellationError {
            return false
        } catch let urlError as URLError where urlError.code == .cancelled {
            return false
        } catch let error as FavoriteError {
            guard !Task.isCancelled else {
                return false
            }
            if error.isNotFound {
                favoriteIDs.remove(listingID)
                favorites.removeAll { $0.listing.id == listingID }
            }
            applyError(
                error,
                failedAction: .setFavorite(listingID: listingID, isFavorited: targetFavorited)
            )
            return false
        } catch {
            guard !Task.isCancelled else {
                return false
            }
            applyError(
                .unexpected(),
                failedAction: .setFavorite(listingID: listingID, isFavorited: targetFavorited)
            )
            return false
        }
    }

    private func upsertFavorite(_ item: FavoriteItem) {
        var updated = favorites.filter { $0.listing.id != item.listing.id }
        updated.append(item)
        favorites = Self.sortFavorites(updated)
    }

    private func applyError(_ error: FavoriteError, failedAction: FailedAction) {
        switch error {
        case .unauthorized:
            isUnauthorized = true
            favorites = []
            favoriteIDs = []
            bannerError = error.userMessage
            isNetworkError = false
            lastFailedAction = nil
        case .forbidden, .notFound, .conflict, .validation:
            bannerError = error.userMessage
            isNetworkError = false
            lastFailedAction = nil
        case .network, .unexpected:
            bannerError = error.userMessage
            isNetworkError = error.isNetworkError
            lastFailedAction = failedAction
        }
    }

    // Match backend ordering: favorites.created_at DESC, listings.id DESC.
    private static func sortFavorites(_ items: [FavoriteItem]) -> [FavoriteItem] {
        var uniqueByListingID: [String: FavoriteItem] = [:]
        for item in items {
            uniqueByListingID[item.listing.id] = item
        }
        return uniqueByListingID.values.sorted { lhs, rhs in
            let dateOrder = compareIsoTimestampsAscending(rhs.favoritedAt, lhs.favoritedAt)
            if dateOrder != .orderedSame {
                return dateOrder == .orderedAscending
            }
            return rhs.listing.id < lhs.listing.id
        }
    }
}
