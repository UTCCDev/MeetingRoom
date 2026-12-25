-- Read-only accounts for partner organisations, signed in with an emailed one-time code.
-- AlterTable
ALTER TABLE `users` MODIFY `role` ENUM('USER', 'ROOM_ADMIN', 'SYSTEM_ADMIN', 'EXTERNAL') NOT NULL DEFAULT 'USER',
    ADD COLUMN `expiresAt` DATETIME(3) NULL,
    ADD COLUMN `loginCodeSentAt` DATETIME(3) NULL;

-- CreateTable
CREATE TABLE `login_codes` (
    `id` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `codeHash` VARCHAR(191) NOT NULL,
    `expiresAt` DATETIME(3) NOT NULL,
    `attempts` INTEGER NOT NULL DEFAULT 0,
    `usedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `login_codes_userId_createdAt_idx`(`userId`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `login_codes` ADD CONSTRAINT `login_codes_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
