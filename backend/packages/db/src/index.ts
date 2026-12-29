export {
  createDbPool,
  extractPgErrorCode,
  extractSafeDbErrorMessage,
  pingDatabase,
  type Database,
  type DbConnection,
  type DbInstance,
  type DbPoolOptions,
  type DbTransaction,
} from "./client.js";
export {
  createPasswordResetToken,
  createSession,
  createUser,
  findActiveSessionWithUser,
  findPasswordResetTokenByHash,
  findUserByEmail,
  findUserById,
  markPasswordResetTokenUsed,
  revokeAllUserSessions,
  revokeSessionById,
  updateUserPassword,
  type ActiveSessionWithUser,
  type CreatePasswordResetTokenInput,
  type CreateSessionInput,
  type CreateUserInput,
} from "./queries/auth.js";
export {
  updateUserActiveMode,
  updateUserAvatar,
  updateUserProfile,
  type UpdateUserProfilePatch,
} from "./queries/profile.js";
export * as schema from "./schema.js";
export {
  passwordResetTokens,
  sessions,
  timestamps,
  users,
  type NewPasswordResetTokenRow,
  type NewSessionRow,
  type NewUserRow,
  type PasswordResetTokenRow,
  type SessionRow,
  type UserMode,
  type UserRole,
  type UserRow,
} from "./schema.js";
