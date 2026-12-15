-- The short list a cleaner is asked about just before they leave, one list for
-- the whole company. Starts with what most short lets want left topped up.
ALTER TABLE "Organization" ADD COLUMN "leaveChecklist" TEXT[] NOT NULL DEFAULT ARRAY[
  'Topped up the soap',
  'Topped up the tea, coffee and sugar',
  'Left a clean tea towel out',
  'Left a clean sponge out'
]::TEXT[];
