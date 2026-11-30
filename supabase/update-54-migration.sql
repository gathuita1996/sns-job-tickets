-- Update 54: remember whether a customer's subscription had expired when they paid (the receipt then asks for a router restart).
alter table public.customer_receipts add column if not exists was_expired boolean not null default false;
notify pgrst, 'reload schema';
