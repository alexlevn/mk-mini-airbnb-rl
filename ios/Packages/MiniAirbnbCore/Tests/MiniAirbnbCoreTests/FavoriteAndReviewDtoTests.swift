import Foundation
import MiniAirbnbCore
import Testing

private let sampleGuestID = "11111111-1111-4111-8111-111111111111"
private let sampleListingID = "33333333-3333-4333-8333-333333333333"
private let sampleBookingID = "44444444-4444-4444-8444-444444444444"
private let sampleReviewID = "55555555-5555-4555-8555-555555555555"

private func makeFavoriteReviewBaseURL() throws -> URL {
    try #require(URL(string: "http://127.0.0.1:23313"))
}

private func makeFavoriteReviewHTTPResponse(url: URL, statusCode: Int) throws -> HTTPURLResponse {
    try #require(
        HTTPURLResponse(
            url: url,
            statusCode: statusCode,
            httpVersion: nil,
            headerFields: ["Content-Type": "application/json"]
        )
    )
}

private struct StaticFavoriteReviewTokenStore: TokenStore, Sendable {
    private let token: String?

    init(token: String?) {
        self.token = token
    }

    func readToken() -> String? { token }
    func writeToken(_ token: String) throws {}
    func clearToken() throws {}
}

private actor CapturedFavoriteReviewRequestBox {
    private(set) var request: URLRequest?

    func store(_ request: URLRequest) {
        self.request = request
    }
}

private let samplePublicListingSummaryJSON = """
    {
      "id": "33333333-3333-4333-8333-333333333333",
      "host_id": "22222222-2222-4222-8222-222222222222",
      "title": "Sunny Mission Loft",
      "description": "Bright loft with skyline views and fast Wi-Fi.",
      "property_type": "apartment",
      "city": "San Francisco",
      "neighborhood": "Mission District",
      "house_rules": "No smoking indoors.",
      "max_guests": 4,
      "bedrooms": 2,
      "beds": 2,
      "bathrooms": 1.5,
      "amenities": ["wifi", "kitchen"],
      "nightly_price_cents": 15000,
      "cleaning_fee_cents": 3500,
      "min_nights": 2,
      "cancellation_policy": "moderate",
      "status": "published",
      "avg_rating": 4.75,
      "review_count": 2,
      "photos": [
        {
          "id": "66666666-6666-4666-8666-666666666666",
          "listing_id": "33333333-3333-4333-8333-333333333333",
          "url": "/uploads/listings/loft-cover.jpg",
          "sort_order": 0,
          "created_at": "2027-06-01T10:00:00.000Z"
        }
      ],
      "created_at": "2027-06-01T10:00:00.000Z",
      "updated_at": "2027-06-02T10:00:00.000Z",
      "is_favorited": true
    }
    """

private let sampleReviewItemJSON = """
    {
      "id": "55555555-5555-4555-8555-555555555555",
      "booking_id": "44444444-4444-4444-8444-444444444444",
      "listing_id": "33333333-3333-4333-8333-333333333333",
      "guest_id": "11111111-1111-4111-8111-111111111111",
      "rating": 5,
      "comment": "Spotless apartment, quiet street, and smooth self check-in.",
      "host_reply": null,
      "host_replied_at": null,
      "created_at": "2027-06-15T12:00:00.000Z",
      "guest": {
        "id": "11111111-1111-4111-8111-111111111111",
        "full_name": "Alex Guest",
        "avatar_url": "/uploads/avatars/alex.jpg"
      }
    }
    """

private let sampleRepliedReviewItemJSON = """
    {
      "id": "55555555-5555-4555-8555-555555555555",
      "booking_id": "44444444-4444-4444-8444-444444444444",
      "listing_id": "33333333-3333-4333-8333-333333333333",
      "guest_id": "11111111-1111-4111-8111-111111111111",
      "rating": 5,
      "comment": "Spotless apartment, quiet street, and smooth self check-in.",
      "host_reply": "Thank you for staying with us, Alex! You are welcome back anytime.",
      "host_replied_at": "2027-06-16T09:30:00.000Z",
      "created_at": "2027-06-15T12:00:00.000Z",
      "guest": {
        "id": "11111111-1111-4111-8111-111111111111",
        "full_name": "Alex Guest",
        "avatar_url": "/uploads/avatars/alex.jpg"
      }
    }
    """

@Suite("Favorites & Reviews DTOs and Backward Compatibility")
struct FavoriteAndReviewDtoTests {
    @Test("All 6 new OpenAPI response DTOs decode cleanly and omit private fields")
    func decodeAllSixFavoriteAndReviewResponses() throws {
        let favoritesListJSON = """
            {
              "favorites": [
                {
                  "listing": \(samplePublicListingSummaryJSON),
                  "favorited_at": "2027-06-10T18:00:00.000Z"
                }
              ]
            }
            """
        let favoritesList = try JSONDecoder().decode(
            FavoritesListResponse.self,
            from: Data(favoritesListJSON.utf8)
        )
        #expect(favoritesList.favorites.count == 1)
        #expect(favoritesList.favorites[0].id == sampleListingID)
        #expect(favoritesList.favorites[0].listing.isFavorited == true)
        #expect(favoritesList.favorites[0].favoritedAt == "2027-06-10T18:00:00.000Z")

        let addFavoriteJSON = """
            {
              "favorite": {
                "listing": \(samplePublicListingSummaryJSON),
                "favorited_at": "2027-06-10T18:00:00.000Z"
              },
              "is_favorited": true
            }
            """
        let addFavorite = try JSONDecoder().decode(
            AddFavoriteResponse.self,
            from: Data(addFavoriteJSON.utf8)
        )
        #expect(addFavorite.isFavorited == true)
        #expect(addFavorite.favorite.listing.id == sampleListingID)
        #expect(addFavorite.favorite.listing.isFavorited == true)

        let removeFavoriteJSON = """
            {
              "listing_id": "33333333-3333-4333-8333-333333333333",
              "is_favorited": false
            }
            """
        let removeFavorite = try JSONDecoder().decode(
            RemoveFavoriteResponse.self,
            from: Data(removeFavoriteJSON.utf8)
        )
        #expect(removeFavorite.listingID == sampleListingID)
        #expect(removeFavorite.isFavorited == false)

        let createReviewJSON = """
            {
              "review": \(sampleReviewItemJSON),
              "listing_rating": {
                "listing_id": "33333333-3333-4333-8333-333333333333",
                "avg_rating": 4.5,
                "review_count": 2
              }
            }
            """
        let createdReview = try JSONDecoder().decode(
            CreateBookingReviewResponse.self,
            from: Data(createReviewJSON.utf8)
        )
        #expect(createdReview.review.id == sampleReviewID)
        #expect(createdReview.review.bookingID == sampleBookingID)
        #expect(createdReview.review.listingID == sampleListingID)
        #expect(createdReview.review.guestID == sampleGuestID)
        #expect(createdReview.review.rating == 5)
        #expect(createdReview.review.hasHostReply == false)
        #expect(createdReview.review.guest.fullName == "Alex Guest")
        #expect(createdReview.review.guest.avatarURL == "/uploads/avatars/alex.jpg")
        #expect(createdReview.listingRating.listingID == sampleListingID)
        #expect(createdReview.listingRating.avgRating == 4.5)
        #expect(createdReview.listingRating.reviewCount == 2)

        let replyJSON = """
            {
              "review": \(sampleRepliedReviewItemJSON)
            }
            """
        let replied = try JSONDecoder().decode(
            ReplyToReviewResponse.self,
            from: Data(replyJSON.utf8)
        )
        #expect(replied.review.hasHostReply == true)
        #expect(
            replied.review.hostReply
                == "Thank you for staying with us, Alex! You are welcome back anytime."
        )
        #expect(replied.review.hostRepliedAt == "2027-06-16T09:30:00.000Z")

        let hostReviewsJSON = """
            {
              "reviews": [
                {
                  "id": "55555555-5555-4555-8555-555555555555",
                  "booking_id": "44444444-4444-4444-8444-444444444444",
                  "listing_id": "33333333-3333-4333-8333-333333333333",
                  "guest_id": "11111111-1111-4111-8111-111111111111",
                  "rating": 5,
                  "comment": "Spotless apartment, quiet street, and smooth self check-in.",
                  "host_reply": null,
                  "host_replied_at": null,
                  "created_at": "2027-06-15T12:00:00.000Z",
                  "guest": {
                    "id": "11111111-1111-4111-8111-111111111111",
                    "full_name": "Alex Guest",
                    "avatar_url": "/uploads/avatars/alex.jpg"
                  },
                  "listing": {
                    "id": "33333333-3333-4333-8333-333333333333",
                    "title": "Sunny Mission Loft",
                    "city": "San Francisco",
                    "neighborhood": "Mission District",
                    "cover_photo_url": "/uploads/listings/loft-cover.jpg"
                  }
                }
              ]
            }
            """
        let hostReviews = try JSONDecoder().decode(
            HostReviewsResponse.self,
            from: Data(hostReviewsJSON.utf8)
        )
        #expect(hostReviews.reviews.count == 1)
        let hostItem = hostReviews.reviews[0]
        #expect(hostItem.listing.title == "Sunny Mission Loft")
        #expect(hostItem.listing.coverPhotoURL == "/uploads/listings/loft-cover.jpg")
        #expect(hostItem.hasHostReply == false)
        #expect(hostItem.reviewItem == createdReview.review)

        // Encoded DTOs never emit private fields.
        let encodedFavorites = try String(
            decoding: JSONEncoder().encode(favoritesList),
            as: UTF8.self
        )
        let encodedHostReviews = try String(
            decoding: JSONEncoder().encode(hostReviews),
            as: UTF8.self
        )
        for text in [encodedFavorites, encodedHostReviews] {
            #expect(!text.contains("full_address"))
            #expect(!text.contains("check_in_instructions"))
            #expect(!text.contains("email"))
            #expect(!text.contains("phone"))
        }
    }

    @Test("Expanded fields on Listing and Booking DTOs decode both new and legacy payloads")
    func decodeExpandedListingAndBookingDTOs() throws {
        // Legacy PublicListingSummary omitting is_favorited defaults to false.
        let legacySummaryJSON = samplePublicListingSummaryJSON.replacingOccurrences(
            of: ",\n  \"is_favorited\": true",
            with: ""
        )
        #expect(!legacySummaryJSON.contains("is_favorited"))
        let legacySummary = try JSONDecoder().decode(
            PublicListingSummary.self,
            from: Data(legacySummaryJSON.utf8)
        )
        #expect(legacySummary.isFavorited == false)

        // PublicListingDetailResponse with is_favorited + reviews.
        let detailWithReviewsJSON = """
            {
              "listing": {
                "id": "33333333-3333-4333-8333-333333333333",
                "host_id": "22222222-2222-4222-8222-222222222222",
                "title": "Sunny Mission Loft",
                "description": "Bright loft with skyline views.",
                "property_type": "apartment",
                "city": "San Francisco",
                "neighborhood": "Mission District",
                "house_rules": null,
                "max_guests": 4,
                "bedrooms": 2,
                "beds": 2,
                "bathrooms": 1.5,
                "amenities": ["wifi"],
                "nightly_price_cents": 15000,
                "cleaning_fee_cents": 3500,
                "min_nights": 2,
                "cancellation_policy": "moderate",
                "status": "published",
                "avg_rating": 5.0,
                "review_count": 1,
                "photos": [],
                "created_at": "2027-06-01T10:00:00.000Z",
                "updated_at": "2027-06-02T10:00:00.000Z",
                "host": {
                  "id": "22222222-2222-4222-8222-222222222222",
                  "full_name": "Jordan Host",
                  "avatar_url": null
                },
                "is_favorited": true
              },
              "calendar": {
                "month": "2027-06",
                "unavailable_dates": ["2027-06-10"]
              },
              "reviews": [\(sampleRepliedReviewItemJSON)]
            }
            """
        let detailResponse = try JSONDecoder().decode(
            PublicListingDetailResponse.self,
            from: Data(detailWithReviewsJSON.utf8)
        )
        #expect(detailResponse.listing.isFavorited == true)
        #expect(detailResponse.reviews.count == 1)
        #expect(detailResponse.reviews[0].hasHostReply == true)

        // Legacy PublicListingDetailResponse omitting is_favorited and reviews defaults cleanly.
        let legacyDetailJSON = """
            {
              "listing": {
                "id": "33333333-3333-4333-8333-333333333333",
                "host_id": "22222222-2222-4222-8222-222222222222",
                "title": "Sunny Mission Loft",
                "description": "Bright loft with skyline views.",
                "property_type": "apartment",
                "city": "San Francisco",
                "neighborhood": "Mission District",
                "house_rules": null,
                "max_guests": 4,
                "bedrooms": 2,
                "beds": 2,
                "bathrooms": 1.5,
                "amenities": ["wifi"],
                "nightly_price_cents": 15000,
                "cleaning_fee_cents": 3500,
                "min_nights": 2,
                "cancellation_policy": "moderate",
                "status": "published",
                "avg_rating": null,
                "review_count": 0,
                "photos": [],
                "created_at": "2027-06-01T10:00:00.000Z",
                "updated_at": "2027-06-02T10:00:00.000Z",
                "host": {
                  "id": "22222222-2222-4222-8222-222222222222",
                  "full_name": "Jordan Host",
                  "avatar_url": null
                }
              },
              "calendar": {
                "month": "2027-06",
                "unavailable_dates": []
              }
            }
            """
        let legacyDetail = try JSONDecoder().decode(
            PublicListingDetailResponse.self,
            from: Data(legacyDetailJSON.utf8)
        )
        #expect(legacyDetail.listing.isFavorited == false)
        #expect(legacyDetail.reviews.isEmpty)

        // GuestBookingDetail with review and has_review + summary projection.
        let bookingDetailJSON = """
            {
              "id": "44444444-4444-4444-8444-444444444444",
              "listing_id": "33333333-3333-4333-8333-333333333333",
              "guest_id": "11111111-1111-4111-8111-111111111111",
              "check_in": "2027-06-10",
              "check_out": "2027-06-13",
              "nights": 3,
              "guests_count": 2,
              "nightly_price_snapshot_cents": 15000,
              "cleaning_fee_snapshot_cents": 3500,
              "total_price_cents": 48500,
              "cancellation_policy_snapshot": "moderate",
              "status": "completed",
              "expires_at": "2027-06-09T10:00:00.000Z",
              "created_at": "2027-06-08T10:00:00.000Z",
              "listing": {
                "id": "33333333-3333-4333-8333-333333333333",
                "title": "Sunny Mission Loft",
                "property_type": "apartment",
                "city": "San Francisco",
                "neighborhood": "Mission District",
                "cover_photo_url": "/uploads/listings/loft-cover.jpg"
              },
              "host": {
                "id": "22222222-2222-4222-8222-222222222222",
                "full_name": "Jordan Host",
                "avatar_url": null
              },
              "has_review": true,
              "guest_note": null,
              "host_decline_reason": null,
              "cancel_reason": null,
              "cancel_penalty_type": null,
              "cancel_penalty_cents": null,
              "confirmed_at": "2027-06-08T12:00:00.000Z",
              "cancelled_at": null,
              "updated_at": "2027-06-14T00:00:00.000Z",
              "full_address": "742 Valencia St, San Francisco, CA",
              "check_in_instructions": "Keypad code 4421",
              "review": \(sampleReviewItemJSON)
            }
            """
        let bookingDetail = try JSONDecoder().decode(
            GuestBookingDetail.self,
            from: Data(bookingDetailJSON.utf8)
        )
        #expect(bookingDetail.hasReview == true)
        #expect(bookingDetail.review?.id == sampleReviewID)
        #expect(bookingDetail.summary.hasReview == true)

        // Summary propagates hasReview true when review is attached even if hasReview flag is false.
        let manualWithReview = GuestBookingDetail(
            id: sampleBookingID,
            listingID: sampleListingID,
            guestID: sampleGuestID,
            checkIn: "2027-06-10",
            checkOut: "2027-06-13",
            nights: 3,
            guestsCount: 2,
            nightlyPriceSnapshotCents: 15_000,
            cleaningFeeSnapshotCents: 3_500,
            totalPriceCents: 48_500,
            cancellationPolicySnapshot: .moderate,
            status: .completed,
            expiresAt: "2027-06-09T10:00:00.000Z",
            createdAt: "2027-06-08T10:00:00.000Z",
            listing: bookingDetail.listing,
            host: bookingDetail.host,
            updatedAt: "2027-06-14T00:00:00.000Z",
            hasReview: false,
            review: bookingDetail.review
        )
        #expect(manualWithReview.hasReview == true)
        #expect(manualWithReview.summary.hasReview == true)

        // Legacy GuestBookingSummary omitting has_review defaults to false.
        let legacyBookingSummaryJSON = """
            {
              "id": "44444444-4444-4444-8444-444444444444",
              "listing_id": "33333333-3333-4333-8333-333333333333",
              "guest_id": "11111111-1111-4111-8111-111111111111",
              "check_in": "2027-06-10",
              "check_out": "2027-06-13",
              "nights": 3,
              "guests_count": 2,
              "nightly_price_snapshot_cents": 15000,
              "cleaning_fee_snapshot_cents": 3500,
              "total_price_cents": 48500,
              "cancellation_policy_snapshot": "moderate",
              "status": "completed",
              "expires_at": "2027-06-09T10:00:00.000Z",
              "created_at": "2027-06-08T10:00:00.000Z",
              "listing": {
                "id": "33333333-3333-4333-8333-333333333333",
                "title": "Sunny Mission Loft",
                "property_type": "apartment",
                "city": "San Francisco",
                "neighborhood": "Mission District",
                "cover_photo_url": null
              },
              "host": {
                "id": "22222222-2222-4222-8222-222222222222",
                "full_name": "Jordan Host",
                "avatar_url": null
              }
            }
            """
        let legacyTripSummary = try JSONDecoder().decode(
            GuestBookingSummary.self,
            from: Data(legacyBookingSummaryJSON.utf8)
        )
        #expect(legacyTripSummary.hasReview == false)
    }

    @Test("validateReviewInput and validateHostReplyInput enforce rating, length, and NUL guards")
    func validateReviewAndHostReplyBoundaries() {
        // Rating boundaries
        let ratingZero = validateReviewInput(rating: 0, comment: "Great place to stay!")
        if case .failure(let error) = ratingZero {
            #expect(error.fieldErrors["rating"] != nil)
            #expect(error.fieldErrors["comment"] == nil)
        } else {
            Issue.record("Expected failure for rating 0")
        }

        let ratingSix = validateReviewInput(rating: 6, comment: "Great place to stay!")
        if case .failure(let error) = ratingSix {
            #expect(error.fieldErrors["rating"] != nil)
        } else {
            Issue.record("Expected failure for rating 6")
        }

        // Comment boundaries: 9 chars, whitespace-only, NUL byte, 10 chars, 1500 chars, 1501 chars
        let tooShort = validateReviewInput(rating: 5, comment: "  123456789  ")
        if case .failure(let error) = tooShort {
            #expect(error.fieldErrors["comment"] != nil)
            #expect(error.fieldErrors["rating"] == nil)
        } else {
            Issue.record("Expected failure for 9-character trimmed comment")
        }

        let nulComment = validateReviewInput(rating: 4, comment: "Lovely stay\0with hidden byte")
        if case .failure(let error) = nulComment {
            #expect(error.fieldErrors["comment"] != nil)
        } else {
            Issue.record("Expected failure for comment containing NUL byte")
        }

        let exactMin = validateReviewInput(rating: 1, comment: "  1234567890  ")
        #expect(
            exactMin == .success(CreateBookingReviewPayload(rating: 1, comment: "1234567890"))
        )

        // Unicode scalar counting matches PostgreSQL length(text) for supplementary-plane emoji.
        let tenEmoji = String(repeating: "\u{1F3E0}", count: 10)
        #expect(
            validateReviewInput(rating: 5, comment: tenEmoji)
                == .success(CreateBookingReviewPayload(rating: 5, comment: tenEmoji))
        )

        let maxComment = String(repeating: "a", count: ReviewConstraints.maxCommentLength)
        let exactMax = validateReviewInput(rating: 5, comment: maxComment)
        #expect(exactMax == .success(CreateBookingReviewPayload(rating: 5, comment: maxComment)))

        let overMax = validateReviewInput(
            rating: 5,
            comment: String(repeating: "a", count: ReviewConstraints.maxCommentLength + 1)
        )
        if case .failure(let error) = overMax {
            #expect(error.fieldErrors["comment"] != nil)
        } else {
            Issue.record("Expected failure for 1501-character comment")
        }

        // Both fields invalid -> both reported in fieldErrors
        let bothInvalid = validateReviewInput(rating: 0, comment: "short")
        if case .failure(let error) = bothInvalid {
            #expect(error.fieldErrors["rating"] != nil)
            #expect(error.fieldErrors["comment"] != nil)
        } else {
            Issue.record("Expected failure when both rating and comment are invalid")
        }

        // Host reply boundaries: blank, NUL byte, 1 char, 1000 chars, 1001 chars
        let blankReply = validateHostReplyInput("   \n\t  ")
        if case .failure(let error) = blankReply {
            #expect(error.fieldErrors["host_reply"] != nil)
        } else {
            Issue.record("Expected failure for blank host reply")
        }

        let nulReply = validateHostReplyInput("Thanks\0again")
        if case .failure(let error) = nulReply {
            #expect(error.fieldErrors["host_reply"] != nil)
        } else {
            Issue.record("Expected failure for host reply with NUL byte")
        }

        let singleCharReply = validateHostReplyInput("  !  ")
        #expect(singleCharReply == .success(ReplyToReviewPayload(hostReply: "!")))

        let maxReply = String(repeating: "b", count: ReviewConstraints.maxHostReplyLength)
        #expect(
            validateHostReplyInput(maxReply) == .success(ReplyToReviewPayload(hostReply: maxReply))
        )

        let overMaxReply = validateHostReplyInput(
            String(repeating: "b", count: ReviewConstraints.maxHostReplyLength + 1)
        )
        if case .failure(let error) = overMaxReply {
            #expect(error.fieldErrors["host_reply"] != nil)
        } else {
            Issue.record("Expected failure for 1001-character host reply")
        }
    }
}

@Suite("Favorites & Reviews APIClient and Repositories")
struct FavoriteAndReviewAPIClientTests {
    @Test("Explore search forwards optional Bearer token when signed in and omits when signed out")
    func exploreSearchForwardsOptionalBearerToken() async throws {
        let baseURL = try makeFavoriteReviewBaseURL()
        let captured = CapturedFavoriteReviewRequestBox()
        let client = APIClient(baseURL: baseURL) { request in
            await captured.store(request)
            let url = try #require(request.url)
            let body = Data("{\"listings\":[\(samplePublicListingSummaryJSON)]}".utf8)
            return (body, try makeFavoriteReviewHTTPResponse(url: url, statusCode: 200))
        }

        let signedInRepo = RemoteExploreRepository(
            apiClient: client,
            tokenStore: StaticFavoriteReviewTokenStore(token: "explore-token")
        )
        let signedInResults = try await signedInRepo.searchListings(query: ListingSearchQuery())
        #expect(signedInResults.count == 1)
        #expect(signedInResults[0].isFavorited == true)
        #expect(
            await captured.request?.value(forHTTPHeaderField: "Authorization")
                == "Bearer explore-token"
        )

        let guestRepo = RemoteExploreRepository(
            apiClient: client,
            tokenStore: StaticFavoriteReviewTokenStore(token: nil)
        )
        _ = try await guestRepo.searchListings(query: ListingSearchQuery())
        #expect(await captured.request?.value(forHTTPHeaderField: "Authorization") == nil)
    }

    @Test("Favorite endpoints send expected HTTP methods, paths, Bearer auth, and resolve media")
    func favoriteEndpointsSendExpectedRequests() async throws {
        let baseURL = try makeFavoriteReviewBaseURL()
        let captured = CapturedFavoriteReviewRequestBox()
        let client = APIClient(baseURL: baseURL) { request in
            await captured.store(request)
            let url = try #require(request.url)
            switch request.httpMethod {
            case "GET":
                let body = Data(
                    """
                    {
                      "favorites": [
                        {
                          "listing": \(samplePublicListingSummaryJSON),
                          "favorited_at": "2027-06-10T18:00:00.000Z"
                        }
                      ]
                    }
                    """.utf8
                )
                return (body, try makeFavoriteReviewHTTPResponse(url: url, statusCode: 200))
            case "PUT":
                let body = Data(
                    """
                    {
                      "favorite": {
                        "listing": \(samplePublicListingSummaryJSON),
                        "favorited_at": "2027-06-10T18:00:00.000Z"
                      },
                      "is_favorited": true
                    }
                    """.utf8
                )
                return (body, try makeFavoriteReviewHTTPResponse(url: url, statusCode: 200))
            case "DELETE":
                let body = Data(
                    #"{"listing_id":"33333333-3333-4333-8333-333333333333","is_favorited":false}"#
                        .utf8
                )
                return (body, try makeFavoriteReviewHTTPResponse(url: url, statusCode: 200))
            default:
                return (Data(), try makeFavoriteReviewHTTPResponse(url: url, statusCode: 405))
            }
        }

        let repo = RemoteFavoriteRepository(
            apiClient: client,
            tokenStore: StaticFavoriteReviewTokenStore(token: "fav-token")
        )
        #expect(
            repo.resolveMediaURL(path: "/uploads/listings/loft-cover.jpg")?.absoluteString
                == "http://127.0.0.1:23313/uploads/listings/loft-cover.jpg"
        )
        #expect(repo.resolveMediaURL(path: nil) == nil)

        let favorites = try await repo.fetchFavorites()
        #expect(favorites.count == 1)
        let listReq = try #require(await captured.request)
        #expect(listReq.httpMethod == "GET")
        #expect(listReq.url?.path == "/api/v1/favorites")
        #expect(listReq.value(forHTTPHeaderField: "Authorization") == "Bearer fav-token")
        #expect(listReq.httpShouldHandleCookies == false)
        #expect(listReq.cachePolicy == .reloadIgnoringLocalCacheData)

        let added = try await repo.addFavorite(listingID: sampleListingID)
        #expect(added.isFavorited == true)
        let addReq = try #require(await captured.request)
        #expect(addReq.httpMethod == "PUT")
        #expect(addReq.url?.path == "/api/v1/favorites/\(sampleListingID)")

        let removed = try await repo.removeFavorite(listingID: sampleListingID)
        #expect(removed.isFavorited == false)
        #expect(removed.listingID == sampleListingID)
        let removeReq = try #require(await captured.request)
        #expect(removeReq.httpMethod == "DELETE")
        #expect(removeReq.url?.path == "/api/v1/favorites/\(sampleListingID)")
    }

    @Test("Review endpoints send expected HTTP methods, paths, query params, and JSON payloads")
    func reviewEndpointsSendExpectedRequests() async throws {
        let baseURL = try makeFavoriteReviewBaseURL()
        let captured = CapturedFavoriteReviewRequestBox()
        let client = APIClient(baseURL: baseURL) { request in
            await captured.store(request)
            let url = try #require(request.url)
            if url.path.hasSuffix("/review") {
                let body = Data(
                    """
                    {
                      "review": \(sampleReviewItemJSON),
                      "listing_rating": {
                        "listing_id": "33333333-3333-4333-8333-333333333333",
                        "avg_rating": 5.0,
                        "review_count": 1
                      }
                    }
                    """.utf8
                )
                return (body, try makeFavoriteReviewHTTPResponse(url: url, statusCode: 201))
            }
            if url.path.hasSuffix("/reply") {
                let body = Data("{\"review\":\(sampleRepliedReviewItemJSON)}".utf8)
                return (body, try makeFavoriteReviewHTTPResponse(url: url, statusCode: 200))
            }
            let body = Data(
                """
                {
                  "reviews": [
                    {
                      "id": "55555555-5555-4555-8555-555555555555",
                      "booking_id": "44444444-4444-4444-8444-444444444444",
                      "listing_id": "33333333-3333-4333-8333-333333333333",
                      "guest_id": "11111111-1111-4111-8111-111111111111",
                      "rating": 5,
                      "comment": "Spotless apartment, quiet street, and smooth self check-in.",
                      "host_reply": null,
                      "host_replied_at": null,
                      "created_at": "2027-06-15T12:00:00.000Z",
                      "guest": {
                        "id": "11111111-1111-4111-8111-111111111111",
                        "full_name": "Alex Guest",
                        "avatar_url": "/uploads/avatars/alex.jpg"
                      },
                      "listing": {
                        "id": "33333333-3333-4333-8333-333333333333",
                        "title": "Sunny Mission Loft",
                        "city": "San Francisco",
                        "neighborhood": "Mission District",
                        "cover_photo_url": "/uploads/listings/loft-cover.jpg"
                      }
                    }
                  ]
                }
                """.utf8
            )
            return (body, try makeFavoriteReviewHTTPResponse(url: url, statusCode: 200))
        }

        let repo = RemoteReviewRepository(
            apiClient: client,
            tokenStore: StaticFavoriteReviewTokenStore(token: "review-token")
        )
        #expect(
            repo.resolveMediaURL(path: "/uploads/avatars/alex.jpg")?.absoluteString
                == "http://127.0.0.1:23313/uploads/avatars/alex.jpg"
        )
        #expect(repo.resolveMediaURL(path: nil) == nil)

        // POST /api/v1/bookings/{bookingId}/review
        let created = try await repo.createBookingReview(
            bookingID: sampleBookingID,
            payload: CreateBookingReviewPayload(
                rating: 5,
                comment: "Spotless apartment, quiet street, and smooth self check-in."
            )
        )
        #expect(created.listingRating.reviewCount == 1)
        let createReq = try #require(await captured.request)
        #expect(createReq.httpMethod == "POST")
        #expect(createReq.url?.path == "/api/v1/bookings/\(sampleBookingID)/review")
        #expect(createReq.value(forHTTPHeaderField: "Authorization") == "Bearer review-token")
        #expect(createReq.value(forHTTPHeaderField: "Content-Type") == "application/json")
        #expect(createReq.httpShouldHandleCookies == false)
        let createBody = try #require(createReq.httpBody)
        let decodedCreatePayload = try JSONDecoder().decode(
            CreateBookingReviewPayload.self,
            from: createBody
        )
        #expect(decodedCreatePayload.rating == 5)

        // POST /api/v1/reviews/{reviewId}/reply
        let replied = try await repo.replyToReview(
            reviewID: sampleReviewID,
            payload: ReplyToReviewPayload(
                hostReply: "Thank you for staying with us, Alex! You are welcome back anytime."
            )
        )
        #expect(replied.review.hasHostReply == true)
        let replyReq = try #require(await captured.request)
        #expect(replyReq.httpMethod == "POST")
        #expect(replyReq.url?.path == "/api/v1/reviews/\(sampleReviewID)/reply")
        let replyBodyText = try String(
            decoding: #require(replyReq.httpBody),
            as: UTF8.self
        )
        #expect(replyBodyText.contains("\"host_reply\""))

        // GET /api/v1/host/reviews (default + listing_id filter)
        let allHostReviews = try await repo.fetchHostReviews()
        #expect(allHostReviews.count == 1)
        let allReq = try #require(await captured.request)
        #expect(allReq.httpMethod == "GET")
        #expect(allReq.url?.path == "/api/v1/host/reviews")
        #expect(allReq.url?.query == nil)

        _ = try await repo.fetchHostReviews(listingID: sampleListingID)
        let filteredReq = try #require(await captured.request)
        let filteredURL = try #require(filteredReq.url)
        let queryItems = try #require(
            URLComponents(url: filteredURL, resolvingAgainstBaseURL: false)?.queryItems
        )
        #expect(queryItems.contains(URLQueryItem(name: "listing_id", value: sampleListingID)))
    }

    @Test("FavoriteRepository maps 400, 401, 403, 404, 409, 500, network, and cancellation")
    func favoriteErrorMapping() async throws {
        let baseURL = try makeFavoriteReviewBaseURL()

        // Missing or blank token -> unauthorized
        let dummyClient = APIClient(baseURL: baseURL) { _ in
            Issue.record("Network should not be called when token is missing")
            throw URLError(.userAuthenticationRequired)
        }
        await #expect(throws: FavoriteError.unauthorized) {
            _ = try await RemoteFavoriteRepository(
                apiClient: dummyClient,
                tokenStore: StaticFavoriteReviewTokenStore(token: nil)
            ).fetchFavorites()
        }
        await #expect(throws: FavoriteError.unauthorized) {
            _ = try await RemoteFavoriteRepository(
                apiClient: dummyClient,
                tokenStore: StaticFavoriteReviewTokenStore(token: "   ")
            ).addFavorite(listingID: sampleListingID)
        }

        // Unsafe listingID rejected before network
        do {
            _ = try await dummyClient.addFavorite(token: "token", listingID: "../other")
            Issue.record("Expected FavoriteError.unexpected")
        } catch let error as FavoriteError {
            #expect(error.errorCode == "UNEXPECTED_ERROR")
        }

        // 400 validation with fieldErrors
        let validationJSON = """
            {
              "error": {
                "code": "VALIDATION_ERROR",
                "message": "Invalid listing identifier.",
                "details": {
                  "issues": [{ "path": "listingId", "message": "Invalid UUID" }]
                }
              }
            }
            """
        let validationRepo = RemoteFavoriteRepository(
            apiClient: APIClient(baseURL: baseURL) { request in
                let url = try #require(request.url)
                return (
                    Data(validationJSON.utf8),
                    try makeFavoriteReviewHTTPResponse(url: url, statusCode: 400)
                )
            },
            tokenStore: StaticFavoriteReviewTokenStore(token: "token")
        )
        do {
            _ = try await validationRepo.addFavorite(listingID: sampleListingID)
            Issue.record("Expected FavoriteError.validation")
        } catch let error as FavoriteError {
            #expect(error.fieldErrors["listingId"] == "Invalid UUID")
            #expect(error.userMessage == "Invalid listing identifier.")
            #expect(error.errorCode == "VALIDATION_ERROR")
        }

        // 401, 403, 404, 409, 503
        let statusCases: [(Int, String, String)] = [
            (401, "UNAUTHORIZED", "Authentication required."),
            (403, "FORBIDDEN", "Access denied."),
            (404, "NOT_FOUND", "Listing not found."),
            (409, "CONFLICT", "Wishlist conflict."),
            (503, "", ""),
        ]
        for (status, code, message) in statusCases {
            let repo = RemoteFavoriteRepository(
                apiClient: APIClient(baseURL: baseURL) { request in
                    let url = try #require(request.url)
                    let payload =
                        code.isEmpty
                        ? Data()
                        : Data(
                            #"{"error":{"code":"\#(code)","message":"\#(message)"}}"#.utf8
                        )
                    return (
                        payload,
                        try makeFavoriteReviewHTTPResponse(url: url, statusCode: status)
                    )
                },
                tokenStore: StaticFavoriteReviewTokenStore(token: "token")
            )
            do {
                _ = try await repo.addFavorite(listingID: sampleListingID)
                Issue.record("Expected FavoriteError for HTTP \(status)")
            } catch let error as FavoriteError {
                switch status {
                case 401:
                    #expect(error.isUnauthorized == true)
                case 403:
                    #expect(error.isForbidden == true)
                    #expect(error.userMessage == message)
                case 404:
                    #expect(error.isNotFound == true)
                    #expect(error.userMessage == message)
                case 409:
                    #expect(error.isConflict == true)
                    #expect(error.errorCode == code)
                default:
                    #expect(error.userMessage.contains("503"))
                }
            }
        }

        // Network error & cancellation
        let offlineRepo = RemoteFavoriteRepository(
            apiClient: APIClient(baseURL: baseURL) { _ in
                throw URLError(.cannotConnectToHost)
            },
            tokenStore: StaticFavoriteReviewTokenStore(token: "token")
        )
        do {
            _ = try await offlineRepo.fetchFavorites()
            Issue.record("Expected FavoriteError.network")
        } catch let error as FavoriteError {
            #expect(error.isNetworkError == true)
            #expect(error.userMessage == FavoriteError.defaultNetworkMessage)
        }

        let cancelledRepo = RemoteFavoriteRepository(
            apiClient: APIClient(baseURL: baseURL) { _ in
                throw URLError(.cancelled)
            },
            tokenStore: StaticFavoriteReviewTokenStore(token: "token")
        )
        await #expect(throws: CancellationError.self) {
            _ = try await cancelledRepo.removeFavorite(listingID: sampleListingID)
        }
    }

    @Test("ReviewRepository maps 400, 401, 403, 404, 409 codes, network, and cancellation")
    func reviewErrorMapping() async throws {
        let baseURL = try makeFavoriteReviewBaseURL()

        // Missing token -> unauthorized
        let dummyClient = APIClient(baseURL: baseURL) { _ in
            Issue.record("Network should not be called when token is missing")
            throw URLError(.userAuthenticationRequired)
        }
        await #expect(throws: ReviewError.unauthorized) {
            _ = try await RemoteReviewRepository(
                apiClient: dummyClient,
                tokenStore: StaticFavoriteReviewTokenStore(token: nil)
            ).fetchHostReviews()
        }

        // Unsafe path IDs rejected before network
        do {
            _ = try await dummyClient.createBookingReview(
                token: "token",
                bookingID: "bad/id",
                payload: CreateBookingReviewPayload(rating: 5, comment: "1234567890")
            )
            Issue.record("Expected ReviewError.unexpected")
        } catch let error as ReviewError {
            #expect(error.errorCode == "UNEXPECTED_ERROR")
        }

        // 400 validation with fieldErrors
        let validationJSON = """
            {
              "error": {
                "code": "VALIDATION_ERROR",
                "message": "Invalid review input.",
                "details": {
                  "issues": [
                    { "path": "comment", "message": "Must be at least 10 characters" }
                  ]
                }
              }
            }
            """
        let validationRepo = RemoteReviewRepository(
            apiClient: APIClient(baseURL: baseURL) { request in
                let url = try #require(request.url)
                return (
                    Data(validationJSON.utf8),
                    try makeFavoriteReviewHTTPResponse(url: url, statusCode: 400)
                )
            },
            tokenStore: StaticFavoriteReviewTokenStore(token: "token")
        )
        do {
            _ = try await validationRepo.createBookingReview(
                bookingID: sampleBookingID,
                payload: CreateBookingReviewPayload(rating: 5, comment: "1234567890")
            )
            Issue.record("Expected ReviewError.validation")
        } catch let error as ReviewError {
            #expect(error.fieldErrors["comment"] == "Must be at least 10 characters")
            #expect(error.userMessage == "Invalid review input.")
        }

        // 403 forbidden
        let forbiddenRepo = RemoteReviewRepository(
            apiClient: APIClient(baseURL: baseURL) { request in
                let url = try #require(request.url)
                let body = Data(
                    #"{"error":{"code":"FORBIDDEN","message":"Only the listing host can reply."}}"#
                        .utf8
                )
                return (body, try makeFavoriteReviewHTTPResponse(url: url, statusCode: 403))
            },
            tokenStore: StaticFavoriteReviewTokenStore(token: "token")
        )
        do {
            _ = try await forbiddenRepo.replyToReview(
                reviewID: sampleReviewID,
                payload: ReplyToReviewPayload(hostReply: "Thanks!")
            )
            Issue.record("Expected ReviewError.forbidden")
        } catch let error as ReviewError {
            #expect(error.isForbidden == true)
            #expect(error.userMessage == "Only the listing host can reply.")
        }

        // 404 notFound
        let notFoundRepo = RemoteReviewRepository(
            apiClient: APIClient(baseURL: baseURL) { request in
                let url = try #require(request.url)
                let body = Data(
                    #"{"error":{"code":"NOT_FOUND","message":"Booking not found."}}"#.utf8
                )
                return (body, try makeFavoriteReviewHTTPResponse(url: url, statusCode: 404))
            },
            tokenStore: StaticFavoriteReviewTokenStore(token: "token")
        )
        do {
            _ = try await notFoundRepo.createBookingReview(
                bookingID: sampleBookingID,
                payload: CreateBookingReviewPayload(rating: 5, comment: "1234567890")
            )
            Issue.record("Expected ReviewError.notFound")
        } catch let error as ReviewError {
            #expect(error.isNotFound == true)
            #expect(error.userMessage == "Booking not found.")
        }

        // 409 conflicts: BOOKING_NOT_COMPLETED, REVIEW_ALREADY_EXISTS, HOST_REPLY_ALREADY_EXISTS
        for conflictCode in [
            "BOOKING_NOT_COMPLETED",
            "REVIEW_ALREADY_EXISTS",
            "HOST_REPLY_ALREADY_EXISTS",
        ] {
            let conflictRepo = RemoteReviewRepository(
                apiClient: APIClient(baseURL: baseURL) { request in
                    let url = try #require(request.url)
                    let body = Data(
                        #"{"error":{"code":"\#(conflictCode)","message":"Conflict: \#(conflictCode)"}}"#
                            .utf8
                    )
                    return (body, try makeFavoriteReviewHTTPResponse(url: url, statusCode: 409))
                },
                tokenStore: StaticFavoriteReviewTokenStore(token: "token")
            )
            do {
                _ = try await conflictRepo.createBookingReview(
                    bookingID: sampleBookingID,
                    payload: CreateBookingReviewPayload(rating: 5, comment: "1234567890")
                )
                Issue.record("Expected ReviewError.conflict for \(conflictCode)")
            } catch let error as ReviewError {
                #expect(error.isConflict == true)
                #expect(error.errorCode == conflictCode)
                #expect(error.userMessage == "Conflict: \(conflictCode)")
            }

            // Fallback userMessage when server message is blank.
            let fallbackConflict = ReviewError.conflict(code: conflictCode, message: " ")
            #expect(!fallbackConflict.userMessage.isEmpty)
        }

        // Network error & cancellation
        let offlineRepo = RemoteReviewRepository(
            apiClient: APIClient(baseURL: baseURL) { _ in
                throw URLError(.timedOut)
            },
            tokenStore: StaticFavoriteReviewTokenStore(token: "token")
        )
        do {
            _ = try await offlineRepo.fetchHostReviews()
            Issue.record("Expected ReviewError.network")
        } catch let error as ReviewError {
            #expect(error.isNetworkError == true)
            #expect(error.userMessage == ReviewError.defaultNetworkMessage)
        }

        let cancelledRepo = RemoteReviewRepository(
            apiClient: APIClient(baseURL: baseURL) { _ in
                throw URLError(.cancelled)
            },
            tokenStore: StaticFavoriteReviewTokenStore(token: "token")
        )
        await #expect(throws: CancellationError.self) {
            _ = try await cancelledRepo.fetchHostReviews()
        }
    }
}
