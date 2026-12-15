import { Inject, Injectable } from "@nestjs/common";
import { ConfigType } from "@nestjs/config";
import * as bcrypt from "bcrypt";
import appConfig from "@src/common/config/app.config";
import { PasswordHasherPort } from "../../application/ports/password-hasher.port";
import { AuthCapacityExceededError } from "../../domain/errors/identity.errors";

interface WaitingOperation {
  deadline: number;
  timer: NodeJS.Timeout;
  resolve: () => void;
  reject: (error: AuthCapacityExceededError) => void;
}

@Injectable()
export class BcryptPasswordHasher implements PasswordHasherPort {
  private activeOperations = 0;
  private readonly waiting: WaitingOperation[] = [];

  constructor(
    @Inject(appConfig.KEY)
    private readonly config: ConfigType<typeof appConfig>,
  ) {}

  async hash(plainPassword: string): Promise<string> {
    return this.run(() => bcrypt.hash(plainPassword, this.config.bcryptRounds));
  }

  async compare(plainPassword: string, passwordHash: string): Promise<boolean> {
    return this.run(() => bcrypt.compare(plainPassword, passwordHash));
  }

  needsRehash(passwordHash: string): boolean {
    // Định dạng bcrypt: $2b$<số vòng>$... ; hash lạ thì coi như cần băm lại.
    const match = /^\$2[aby]\$(\d{2})\$/.exec(passwordHash);
    return !match || Number(match[1]) !== this.config.bcryptRounds;
  }

  private async run<T>(operation: () => Promise<T>): Promise<T> {
    const limit = this.config.bcryptMaxConcurrent;
    if (limit === 0) return operation();

    if (this.activeOperations < limit) {
      this.activeOperations++;
    } else {
      await this.waitForSlot();
    }

    try {
      return await operation();
    } finally {
      this.releaseSlot();
    }
  }

  private async waitForSlot(): Promise<void> {
    if (this.waiting.length >= this.config.bcryptMaxQueue) {
      throw new AuthCapacityExceededError();
    }

    const timeout = this.config.bcryptQueueTimeoutMs;
    return new Promise((resolve, reject) => {
      const waiter: WaitingOperation = {
        deadline: performance.now() + timeout,
        timer: setTimeout(() => {
          this.waiting.splice(this.waiting.indexOf(waiter), 1);
          reject(new AuthCapacityExceededError());
        }, timeout),
        resolve,
        reject,
      };
      this.waiting.push(waiter);
    });
  }

  private releaseSlot(): void {
    let next = this.waiting.shift();
    while (next) {
      clearTimeout(next.timer);
      if (performance.now() < next.deadline) {
        // Hand off the occupied slot before a newly arriving request can take it.
        next.resolve();
        return;
      }
      next.reject(new AuthCapacityExceededError());
      next = this.waiting.shift();
    }
    this.activeOperations--;
  }
}
