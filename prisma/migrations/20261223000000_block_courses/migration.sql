-- AlterTable
ALTER TABLE `class_sessions` ADD COLUMN `startDate` DATE NULL,
    ADD COLUMN `endDate` DATE NULL;

-- CreateTable
CREATE TABLE `course_date_ranges` (
    `id` VARCHAR(191) NOT NULL,
    `semesterId` VARCHAR(191) NOT NULL,
    `courseCode` VARCHAR(191) NOT NULL,
    `section` INTEGER NULL,
    `startDate` DATE NOT NULL,
    `endDate` DATE NOT NULL,

    INDEX `course_date_ranges_semesterId_idx`(`semesterId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `course_date_ranges` ADD CONSTRAINT `course_date_ranges_semesterId_fkey` FOREIGN KEY (`semesterId`) REFERENCES `semesters`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
