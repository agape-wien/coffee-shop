-- "Replaces the milk type" moves from single options to their group.
ALTER TABLE "OptionGroup" ADD COLUMN "replacesMilk" BOOLEAN NOT NULL DEFAULT false;

-- Keep what was already set: a "pick one" group with a flagged option becomes a milk group.
UPDATE "OptionGroup" SET "replacesMilk" = true
WHERE "rule" = 'SINGLE'
  AND EXISTS (SELECT 1 FROM "Option" WHERE "Option"."groupId" = "OptionGroup"."id" AND "Option"."replacesMilk");

ALTER TABLE "Option" DROP COLUMN "replacesMilk";
