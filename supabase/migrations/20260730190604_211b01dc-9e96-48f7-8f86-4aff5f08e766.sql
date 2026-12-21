CREATE POLICY "No direct access to site gate"
ON public.site_gate
FOR ALL
TO public
USING (false)
WITH CHECK (false);