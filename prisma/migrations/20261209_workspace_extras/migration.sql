CREATE TABLE "WorkspaceExtras" (
    "id" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    CONSTRAINT "WorkspaceExtras_pkey" PRIMARY KEY ("id")
);
