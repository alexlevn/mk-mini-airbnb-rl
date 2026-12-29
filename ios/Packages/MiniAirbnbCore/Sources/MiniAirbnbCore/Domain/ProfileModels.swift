import Foundation

public struct UpdateProfilePayload: Codable, Equatable, Sendable {
    public let fullName: String
    public let phone: String?
    public let bio: String?

    enum CodingKeys: String, CodingKey {
        case fullName = "full_name"
        case phone
        case bio
    }

    public init(fullName: String, phone: String?, bio: String?) {
        self.fullName = fullName
        self.phone = phone
        self.bio = bio
    }

    public func encode(to encoder: any Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encode(fullName, forKey: .fullName)
        // Encode explicit JSON nulls so PATCH /api/v1/profile clears phone/bio on the server.
        if let phone {
            try container.encode(phone, forKey: .phone)
        } else {
            try container.encodeNil(forKey: .phone)
        }
        if let bio {
            try container.encode(bio, forKey: .bio)
        } else {
            try container.encodeNil(forKey: .bio)
        }
    }
}

public struct UpdateModePayload: Codable, Equatable, Sendable {
    public let activeMode: UserMode

    enum CodingKeys: String, CodingKey {
        case activeMode = "active_mode"
    }

    public init(activeMode: UserMode) {
        self.activeMode = activeMode
    }
}

public struct AvatarUploadData: Equatable, Sendable {
    public let data: Data
    public let filename: String
    public let mimeType: String

    public init(data: Data, filename: String, mimeType: String) {
        self.data = data
        self.filename = filename
        self.mimeType = mimeType
    }
}

public enum ProfileFieldKey {
    public static let fullName = "full_name"
    public static let phone = "phone"
    public static let bio = "bio"
    public static let avatar = "avatar"
}

public enum ProfileValidation {
    public static let maxAvatarBytes = 5_242_880
    public static let allowedAvatarMimeTypes = [
        "image/jpeg",
        "image/png",
        "image/webp",
    ]

    public static func validateProfile(
        fullName: String,
        phone: String?,
        bio: String?
    ) -> [String: String] {
        var errors: [String: String] = [:]

        if let fullNameError = AuthValidation.validateFullName(fullName) {
            errors[ProfileFieldKey.fullName] = fullNameError
        }
        if let phoneError = validatePhone(phone) {
            errors[ProfileFieldKey.phone] = phoneError
        }
        if let bioError = validateBio(bio) {
            errors[ProfileFieldKey.bio] = bioError
        }

        return errors
    }

    public static func validatePhone(_ rawValue: String?) -> String? {
        guard let rawValue else {
            return nil
        }

        let trimmed = rawValue.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmed.count > 30 {
            return "Phone must be at most 30 characters."
        }
        if rawValue.contains("\0") {
            return "Phone contains invalid characters."
        }
        return nil
    }

    public static func validateBio(_ rawValue: String?) -> String? {
        guard let rawValue else {
            return nil
        }

        let trimmed = rawValue.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmed.count > 500 {
            return "Bio must be at most 500 characters."
        }
        if rawValue.contains("\0") {
            return "Bio contains invalid characters."
        }
        return nil
    }

    public static func normalizeOptionalText(_ rawValue: String?) -> String? {
        guard let rawValue else {
            return nil
        }

        let trimmed = rawValue.trimmingCharacters(in: .whitespacesAndNewlines)
        return trimmed.isEmpty ? nil : trimmed
    }

    public static func validateAvatar(_ avatar: AvatarUploadData) -> String? {
        if avatar.data.isEmpty {
            return "Avatar image file is required."
        }
        if avatar.data.count > maxAvatarBytes {
            return "Image file must be at most 5 MB."
        }

        let normalizedMimeType =
            avatar.mimeType
            .trimmingCharacters(in: .whitespacesAndNewlines)
            .lowercased()
        if !allowedAvatarMimeTypes.contains(normalizedMimeType) {
            return "Only JPEG, PNG, and WebP images are supported."
        }

        return nil
    }
}
