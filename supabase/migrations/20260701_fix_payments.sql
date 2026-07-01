-- ALTER payments table to add missing fields for reference_no and paid_at
ALTER TABLE public.payments ADD COLUMN IF NOT EXISTS reference_no TEXT;
ALTER TABLE public.payments ADD COLUMN IF NOT EXISTS paid_at TIMESTAMP WITH TIME ZONE DEFAULT NOW();
