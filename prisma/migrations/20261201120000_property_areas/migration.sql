-- AlterTable
ALTER TABLE "Property" ADD COLUMN "area" TEXT;

-- AlterTable
ALTER TABLE "User" ADD COLUMN "viewAreas" TEXT[] DEFAULT ARRAY[]::TEXT[];
