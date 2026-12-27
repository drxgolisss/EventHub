ALTER TABLE challenges ADD COLUMN notes TEXT CHECK (notes IS NULL OR length(notes) <= 500);
