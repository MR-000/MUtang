-- GCash incoming notification audit logs and dedicated phone heartbeat status

CREATE TABLE IF NOT EXISTS public.gcash_webhook_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    source TEXT NOT NULL DEFAULT 'webhook',
    package_name TEXT,
    device_id TEXT,
    raw_message TEXT NOT NULL,
    parsed_amount NUMERIC(12, 2),
    parsed_ref_no TEXT,
    is_hash_ref BOOLEAN NOT NULL DEFAULT FALSE,
    matched_request_id UUID,
    status TEXT NOT NULL CHECK (status IN ('success', 'duplicate', 'unmatched', 'parse_failed', 'error', 'unauthorized')),
    reason TEXT,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_gcash_webhook_logs_created_at
    ON public.gcash_webhook_logs (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_gcash_webhook_logs_ref_no
    ON public.gcash_webhook_logs (parsed_ref_no);

CREATE INDEX IF NOT EXISTS idx_gcash_webhook_logs_status
    ON public.gcash_webhook_logs (status);

CREATE TABLE IF NOT EXISTS public.gcash_device_heartbeats (
    device_id TEXT PRIMARY KEY,
    device_name TEXT,
    app_version TEXT,
    battery_level INTEGER,
    is_charging BOOLEAN,
    listener_enabled BOOLEAN,
    pending_queue_count INTEGER NOT NULL DEFAULT 0,
    last_seen_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
);

ALTER TABLE public.gcash_webhook_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gcash_device_heartbeats ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins can read gcash webhook logs" ON public.gcash_webhook_logs;
CREATE POLICY "Admins can read gcash webhook logs"
    ON public.gcash_webhook_logs
    FOR SELECT
    USING (
        EXISTS (
            SELECT 1 FROM public.profiles
            WHERE profiles.id = auth.uid() AND profiles.is_admin = TRUE
        )
    );

DROP POLICY IF EXISTS "Admins can read gcash device heartbeats" ON public.gcash_device_heartbeats;
CREATE POLICY "Admins can read gcash device heartbeats"
    ON public.gcash_device_heartbeats
    FOR SELECT
    USING (
        EXISTS (
            SELECT 1 FROM public.profiles
            WHERE profiles.id = auth.uid() AND profiles.is_admin = TRUE
        )
    );
