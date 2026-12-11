export const PASSWORD_HASHER = "PASSWORD_HASHER";

export interface PasswordHasherPort {
  hash(plainPassword: string): Promise<string>;
  compare(plainPassword: string, passwordHash: string): Promise<boolean>;
  /** true nếu hash được tạo với cấu hình khác hiện tại (vd. số vòng bcrypt cũ). */
  needsRehash(passwordHash: string): boolean;
}
