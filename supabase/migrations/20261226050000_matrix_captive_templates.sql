ALTER TABLE marketplace.matrix_captive_portals
  ADD COLUMN IF NOT EXISTS template varchar(40) NOT NULL DEFAULT 'aurora';

ALTER TABLE marketplace.matrix_captive_portals
  ADD CONSTRAINT matrix_captive_portals_template_ck
  CHECK (template IN ('aurora','badge','board','christmas','snow','blossom'));
