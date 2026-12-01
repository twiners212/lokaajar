const COMMON_WEAK_PASSWORDS = new Set([
  "password",
  "password1",
  "password123",
  "password1234",
  "12345678",
  "123456789",
  "1234567890",
  "87654321",
  "qwerty12",
  "qwerty123",
  "qwertyui",
  "qwertyuiop",
  "admin123",
  "admin1234",
  "welcome1",
  "welcome123",
  "letmein1",
  "abc12345",
  "lokaajar",
  "lokaajar123",
  "sekolah1",
  "sekolah123",
  "indonesia",
  "11111111",
  "00000000",
]);

export interface PasswordValidationResult {
  valid: boolean;
  message?: string;
}

/**
 * Enforces SEC-001 staff password policy (min 8 chars, max 128 chars,
 * rejects common/weak passwords and trivial repeated characters).
 */
export function validatePasswordStrength(
  password: string,
  email?: string
): PasswordValidationResult {
  if (password.length < 8) {
    return {
      valid: false,
      message: "Kata sandi minimal 8 karakter.",
    };
  }

  if (password.length > 128) {
    return {
      valid: false,
      message: "Kata sandi maksimal 128 karakter.",
    };
  }

  const normalized = password.trim().toLowerCase();
  if (COMMON_WEAK_PASSWORDS.has(normalized)) {
    return {
      valid: false,
      message: "Kata sandi terlalu umum dan mudah ditebak. Gunakan kombinasi yang lebih kuat.",
    };
  }

  if (/^(.)\1{7,}$/.test(password)) {
    return {
      valid: false,
      message: "Kata sandi tidak boleh hanya terdiri dari satu karakter berulang.",
    };
  }

  if (email) {
    const normalizedEmail = email.trim().toLowerCase();
    const localPart = normalizedEmail.split("@")[0] ?? "";
    if (normalized === normalizedEmail || (localPart.length >= 4 && normalized === localPart)) {
      return {
        valid: false,
        message: "Kata sandi tidak boleh sama dengan alamat email Anda.",
      };
    }
  }

  return { valid: true };
}
