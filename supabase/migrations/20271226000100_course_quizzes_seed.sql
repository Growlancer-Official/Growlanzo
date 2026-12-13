-- 20271226000100_course_quizzes_seed.sql
--
-- Authored test banks for the six courses, plus the required marketplace-safety
-- course that every freelancer must clear before working with clients.
--
-- Questions are exit checks, not trivia: each one tests a decision the lesson
-- asked the learner to make. The answer key lives only in this table, which no
-- client can read; grading happens in submit_course_quiz.

-- ── Web Development Foundations ────────────────────────────────────────────
DO $seed$
DECLARE v UUID;
BEGIN
  SELECT id INTO v FROM public.skill_courses WHERE slug = 'web-development-foundations';
  IF v IS NULL THEN RETURN; END IF;

  INSERT INTO public.skill_course_questions (course_id, position, prompt, options, correct_index, explanation) VALUES
  (v, 1, 'A page shows its main content only after JavaScript runs. What is the most likely cost?',
   jsonb_build_array('Slower first paint and crawlers that see an empty page', 'A larger CSS file', 'A broken DNS record', 'A memory leak in the browser'),
   0, 'HTML that arrives first is what paints and what crawlers read. Content created only after JS is late for both.'),
  (v, 2, 'Which element gives keyboard focus and Enter/Space activation for free?',
   jsonb_build_array('A styled <div>', 'A <button>', 'A <span> with onclick', 'An <a> without href'),
   1, 'A real <button> carries focus, activation and a role. A clickable div breaks keyboard and screen-reader use.'),
  (v, 3, 'A fetch can fail. Which set of states must the screen handle?',
   jsonb_build_array('Success only', 'Success and loading', 'Success, loading, empty and error', 'Only the error'),
   2, 'Network calls have three outcomes plus the empty result. Handling only success is the top cause of broken screens.'),
  (v, 4, 'You store both `items` and `itemCount` in state. What usually happens next?',
   jsonb_build_array('Nothing, React keeps them in sync', 'They drift apart after an update', 'The page re-renders too often', 'The list becomes read-only'),
   1, 'Two sources of truth for one value drift. Store the list and read its length.'),
  (v, 5, 'What is the fastest way to catch an unreadable layout on a phone?',
   jsonb_build_array('Zoom out on desktop', 'Resize to 360px and tab through with the keyboard', 'Add more breakpoints first', 'Increase the base font size'),
   1, '360px plus keyboard navigation exposes both the layout break and the focus order in one pass.')
  ON CONFLICT (course_id, position) DO UPDATE
    SET prompt = EXCLUDED.prompt, options = EXCLUDED.options,
        correct_index = EXCLUDED.correct_index, explanation = EXCLUDED.explanation;
END $seed$;

-- ── UI/UX Design Systems ───────────────────────────────────────────────────
DO $seed$
DECLARE v UUID;
BEGIN
  SELECT id INTO v FROM public.skill_courses WHERE slug = 'ui-ux-design-systems';
  IF v IS NULL THEN RETURN; END IF;

  INSERT INTO public.skill_course_questions (course_id, position, prompt, options, correct_index, explanation) VALUES
  (v, 1, 'A client says "make it look premium". What should you do before designing?',
   jsonb_build_array('Pick a premium template', 'Ask who the user is, what they must finish, and what they see first', 'Add more whitespace', 'Ask for their brand colours'),
   1, 'The request is a solution, not a problem. Five clarifying answers prevent most revision cycles.'),
  (v, 2, 'A screen has five elements with equal visual weight. What is missing?',
   jsonb_build_array('Colour', 'Hierarchy', 'Animation', 'A grid'),
   1, 'Hierarchy means one clear focal point. Everything else should be quieter.'),
  (v, 3, 'Why use a spacing scale (4, 8, 12, 16, 24, 32)?',
   jsonb_build_array('It makes files smaller', 'It removes arbitrary decisions and makes screens feel like one product', 'It speeds up image loading', 'It is required by Figma'),
   1, 'A scale removes a hundred small decisions and keeps unrelated screens consistent.'),
  (v, 4, 'What belongs in a component sheet?',
   jsonb_build_array('Only the default state', 'Every state the product uses: default, hover, focus, disabled, loading, error, empty', 'Only the colours', 'A finished marketing page'),
   1, 'A component sheet is a contract with the developer: build every state once and reuse it.'),
  (v, 5, 'Which handoff detail prevents the most developer questions?',
   jsonb_build_array('A pretty cover image', 'Real content at its longest, measured spacing, and annotated behaviour', 'A second colour palette', 'A video voice-over'),
   1, 'Real strings, measured spacing and stated behaviour answer the questions before they are asked.')
  ON CONFLICT (course_id, position) DO UPDATE
    SET prompt = EXCLUDED.prompt, options = EXCLUDED.options,
        correct_index = EXCLUDED.correct_index, explanation = EXCLUDED.explanation;
END $seed$;

-- ── Content Writing That Converts ──────────────────────────────────────────
DO $seed$
DECLARE v UUID;
BEGIN
  SELECT id INTO v FROM public.skill_courses WHERE slug = 'content-writing-that-converts';
  IF v IS NULL THEN RETURN; END IF;

  INSERT INTO public.skill_course_questions (course_id, position, prompt, options, correct_index, explanation) VALUES
  (v, 1, 'Which headline promise is usable?',
   jsonb_build_array('High quality work', 'We use React and Tailwind', 'Ship a working store in two weeks', 'Professional services since 2019'),
   2, 'A promise names an outcome the reader wants, not a tool or a claim about you.'),
  (v, 2, 'Where does the strongest proof go?',
   jsonb_build_array('At the bottom of the page', 'Directly under the promise, where doubt appears', 'In the footer', 'Only in a PDF'),
   1, 'Doubt appears right after the promise. Answer it there.'),
  (v, 3, 'Which heading passes the skim test?',
   jsonb_build_array('Introduction', 'Here is what breaks first', 'Section 2', 'More about us'),
   1, 'A heading that is a statement survives a skim; a label does not.'),
  (v, 4, 'You cut 20% of a draft. What usually improves first?',
   jsonb_build_array('Word count only', 'Clarity: weaker hedges and throat-clearing disappear', 'SEO score', 'The title'),
   1, 'Most cutting removes hedging and set-up, which is what made the piece slow to read.'),
  (v, 5, 'Which SEO choice is honest and durable?',
   jsonb_build_array('Repeating the keyword in every paragraph', 'One page answering one real query, titled for the outcome', 'Hiding keywords in white text', 'Buying backlinks'),
   1, 'The page that answers the question is the page that ranks, and the practice survives an audit.')
  ON CONFLICT (course_id, position) DO UPDATE
    SET prompt = EXCLUDED.prompt, options = EXCLUDED.options,
        correct_index = EXCLUDED.correct_index, explanation = EXCLUDED.explanation;
END $seed$;

-- ── SEO and Digital Marketing ──────────────────────────────────────────────
DO $seed$
DECLARE v UUID;
BEGIN
  SELECT id INTO v FROM public.skill_courses WHERE slug = 'seo-and-digital-marketing';
  IF v IS NULL THEN RETURN; END IF;

  INSERT INTO public.skill_course_questions (course_id, position, prompt, options, correct_index, explanation) VALUES
  (v, 1, 'Search results for a query are all listicles. Which page format fits that intent?',
   jsonb_build_array('A product landing page', 'A listicle that is more useful than the current results', 'A login page', 'A press release'),
   1, 'Match the format that already satisfies the searcher, then be more useful.'),
  (v, 2, 'Where does the primary query belong?',
   jsonb_build_array('Only in the meta keywords tag', 'In the title, H1 and first 100 words, naturally', 'In every image alt tag', 'In the footer'),
   1, 'Title, H1 and opening copy carry the query without stuffing.'),
  (v, 3, 'What is a topic cluster?',
   jsonb_build_array('Ten unrelated posts', 'One pillar page plus specific pages that link to it', 'A folder of drafts', 'A keyword list'),
   1, 'A cluster builds authority around one topic instead of scattered posts.'),
  (v, 4, 'Which three numbers belong in a client report?',
   jsonb_build_array('Followers, likes, shares', 'Impressions, clicks, bounce rate', 'Qualified sessions, conversion actions, cost or effort per result', 'Page views and time on page'),
   2, 'Connect reach to an outcome and the effort that produced it.'),
  (v, 5, 'A page has many impressions and few clicks. What do you fix first?',
   jsonb_build_array('The title and description', 'The server', 'The logo', 'The footer links'),
   0, 'Impressions with poor clicks is a title/description problem.'),
  (v, 6, 'A month is flat. What is the honest report?',
   jsonb_build_array('Hide the month', 'Say it is flat, explain what changed and when the effect should appear', 'Report impressions instead', 'Blame the algorithm'),
   1, 'Clients trust the person who reports bad news early more than a decorated graph.')
  ON CONFLICT (course_id, position) DO UPDATE
    SET prompt = EXCLUDED.prompt, options = EXCLUDED.options,
        correct_index = EXCLUDED.correct_index, explanation = EXCLUDED.explanation;
END $seed$;

-- ── Mobile App Development ─────────────────────────────────────────────────
DO $seed$
DECLARE v UUID;
BEGIN
  SELECT id INTO v FROM public.skill_courses WHERE slug = 'mobile-app-development';
  IF v IS NULL THEN RETURN; END IF;

  INSERT INTO public.skill_course_questions (course_id, position, prompt, options, correct_index, explanation) VALUES
  (v, 1, 'How many top-level destinations should a tab bar hold?',
   jsonb_build_array('Three to five', 'Eight to ten', 'As many as the app has screens', 'One'),
   0, 'A small set of destinations stays learnable; detail belongs one level down.'),
  (v, 2, 'Where do primary actions belong on a phone?',
   jsonb_build_array('Top-left corner', 'Lower third, within thumb reach, at least 44x44 points', 'Wherever the design looks balanced', 'In a settings screen'),
   1, 'Thumb reach and a 44pt target are the baseline for a usable action.'),
  (v, 3, 'The device goes offline after a list loads. What should happen?',
   jsonb_build_array('Show a blank screen', 'Keep the cached list, label it, and explain the offline state', 'Crash with an alert', 'Retry forever silently'),
   1, 'Cached data with a clear label beats an empty screen and an endless spinner.'),
  (v, 4, 'Which state must survive a screen unmount?',
   jsonb_build_array('A dropdown open flag', 'A hover style', 'Data the user expects to still be there', 'The animation position'),
   2, 'Anything expected to persist belongs in storage, not in a component variable.'),
  (v, 5, 'A permission is denied. What must remain true?',
   jsonb_build_array('The app becomes unusable', 'The app stays usable and explains the limitation', 'The app asks again immediately', 'The screen closes'),
   1, 'A denial is a supported state, not a dead end.'),
  (v, 6, 'Which belongs in the pre-release checklist?',
   jsonb_build_array('Fresh install, upgrade, permissions, offline, large font', 'Only the fresh install', 'A screenshot of the home screen', 'A new app icon'),
   0, 'The checklist covers the install paths and the states a store review will hit.')
  ON CONFLICT (course_id, position) DO UPDATE
    SET prompt = EXCLUDED.prompt, options = EXCLUDED.options,
        correct_index = EXCLUDED.correct_index, explanation = EXCLUDED.explanation;
END $seed$;

-- ── Data Analysis with SQL ─────────────────────────────────────────────────
DO $seed$
DECLARE v UUID;
BEGIN
  SELECT id INTO v FROM public.skill_courses WHERE slug = 'data-analysis-with-sql';
  IF v IS NULL THEN RETURN; END IF;

  INSERT INTO public.skill_course_questions (course_id, position, prompt, options, correct_index, explanation) VALUES
  (v, 1, 'One customer row joins many orders, and you SUM the customer total. What happens?',
   jsonb_build_array('Nothing, SQL deduplicates', 'The customer total is counted once per order', 'The query fails', 'The total is rounded'),
   1, 'Joining to a child table multiplies parent rows. Aggregate at the grain you need.'),
  (v, 2, 'You need customers with no orders. Which approach is correct?',
   jsonb_build_array('LEFT JOIN orders, then WHERE orders.id IS NULL', 'NOT IN on a nullable column', 'INNER JOIN', 'EXISTS on a wrong key'),
   0, 'LEFT JOIN plus an IS NULL test keeps the rows that have no match.'),
  (v, 3, 'What does the grain of a table mean?',
   jsonb_build_array('The number of columns', 'What one row represents', 'The primary key name', 'The table size'),
   1, 'Grain is what a single row means: an order, a line item, an event.'),
  (v, 4, 'Why does an unordered report matter?',
   jsonb_build_array('It looks untidy', 'The same query can return rows in a different order each run', 'It is slower', 'It breaks the index'),
   1, 'Without ORDER BY the result is not reproducible, so a client cannot trust a re-run.'),
  (v, 5, 'What belongs beside a number you deliver?',
   jsonb_build_array('A bigger chart', 'The question it answers and the assumptions in the query', 'A second number', 'The raw export'),
   1, 'A number without its question and assumptions cannot be defended or reproduced.')
  ON CONFLICT (course_id, position) DO UPDATE
    SET prompt = EXCLUDED.prompt, options = EXCLUDED.options,
        correct_index = EXCLUDED.correct_index, explanation = EXCLUDED.explanation;
END $seed$;

-- ── Required safety course ─────────────────────────────────────────────────
DO $safety$
DECLARE
  v_course UUID;
  v_module UUID;
BEGIN
  INSERT INTO public.skill_courses
    (slug, title, summary, description, skill_keys, category, level, estimated_minutes, outcome, is_required, sort_order)
  VALUES
    ('marketplace-safety-and-scam-defence',
     'Marketplace Safety and Scam Defence',
     'Clear every Growlanzo engagement safely: spot fake clients, fake escrow proofs and off-platform payment traps.',
     'A short, mandatory track for every freelancer and client. It explains how escrow actually protects a contract, the scam patterns that target freelancers, what a real client never asks for, and exactly what to do when something looks wrong. The test at the end is the same one the platform uses to mark your account as safety-aware.',
     ARRAY['marketplace safety'],
     'Safety', 'beginner', 45,
     'You can recognise the six common scam patterns and report them correctly.',
     true, 0)
  ON CONFLICT (slug) DO UPDATE SET
    title = EXCLUDED.title, summary = EXCLUDED.summary, description = EXCLUDED.description,
    skill_keys = EXCLUDED.skill_keys, category = EXCLUDED.category, level = EXCLUDED.level,
    estimated_minutes = EXCLUDED.estimated_minutes, outcome = EXCLUDED.outcome,
    is_required = true, is_published = true
  RETURNING id INTO v_course;

  INSERT INTO public.skill_course_modules (course_id, position, title, summary)
  VALUES (v_course, 1, 'How escrow protects you',
          'Where the money sits, who can move it, and why the app is the only source of truth.')
  ON CONFLICT (course_id, position) DO UPDATE SET title = EXCLUDED.title, summary = EXCLUDED.summary
  RETURNING id INTO v_module;
  INSERT INTO public.skill_course_lessons (module_id, position, title, body_md, duration_minutes) VALUES
  (v_module, 1, 'The only real proof of payment',
   $lesson$A client can send you a screenshot, a PDF, an email, or a message from a "finance department". None of those are proof. The only proof that a contract is funded is the escrow row in your Growlanzo workspace.

If the app shows the milestone as funded, the money exists and the platform holds it. If the app does not show it, the money does not exist for this contract — whatever the screenshot says. Screenshots are trivial to edit.

**Practice:** open one of your contracts and find where the app states the escrow amount. That is the screen you trust, and nothing outside it.$lesson$, 5),
  (v_module, 2, 'Who can move the money',
   $lesson$Money moves only through Growlanzo contract actions: fund, deliver, release, dispute, refund. Every one of them leaves a record you can see.

No support agent, no client, and no "account manager" can move your money by asking you to pay a fee, send a gift card, or transfer to a personal account. If a request to move money arrives outside the app, it is not from the platform.

**Practice:** list every way money can leave a contract in the app. Anything not on that list is a red flag.$lesson$, 5)
  ON CONFLICT (module_id, position) DO UPDATE SET title = EXCLUDED.title, body_md = EXCLUDED.body_md, duration_minutes = EXCLUDED.duration_minutes;

  INSERT INTO public.skill_course_modules (course_id, position, title, summary)
  VALUES (v_course, 2, 'The six patterns that target freelancers',
          'Advance fee, overpayment, off-platform move, fake client, credential phishing, free work.')
  ON CONFLICT (course_id, position) DO UPDATE SET title = EXCLUDED.title, summary = EXCLUDED.summary
  RETURNING id INTO v_module;
  INSERT INTO public.skill_course_lessons (module_id, position, title, body_md, duration_minutes) VALUES
  (v_module, 1, 'The six patterns, in one page',
   $lesson$**1. Advance fee.** "Pay a refundable registration / training / verification fee to unlock the contract." A real client never charges you to be hired.

**2. Overpayment.** A "client" pays too much by cheque or transfer, then asks you to send the difference back. The original payment reverses and your money is gone.

**3. Off-platform move.** "Let us continue on WhatsApp / Telegram, it is easier." This removes escrow, the contract record and every protection you have. It is also how most disputes become unfixable.

**4. Fake client.** No history, a generic name, a free email domain, and urgency ("start today, payment tomorrow"). Urgency is the pressure that skips your checks.

**5. Credential phishing.** A link that asks you to "re-verify" your Growlanzo or bank login. Growlanzo never asks for your password by email or chat.

**6. Free "test work".** An unpaid task that is the actual deliverable. A paid trial milestone is fine; free production work is not.

**Practice:** read a recent client message and name which pattern, if any, it resembles.$lesson$, 8),
  (v_module, 2, 'What a real client does',
   $lesson$A real client on Growlanzo funds escrow before work starts, keeps the conversation in the app, accepts a written scope, and pays through the contract. They may negotiate price or timeline — that is normal. They do not need your password, your bank OTP, a fee, or a move to another app.

If a client resists escrow, the honest answer is simple: "I only work through Growlanzo contracts, because escrow protects both of us." A real client accepts that. A scammer argues with it.

**Practice:** write that sentence in your own words. You will use it.$lesson$, 6)
  ON CONFLICT (module_id, position) DO UPDATE SET title = EXCLUDED.title, body_md = EXCLUDED.body_md, duration_minutes = EXCLUDED.duration_minutes;

  INSERT INTO public.skill_course_modules (course_id, position, title, summary)
  VALUES (v_course, 3, 'When something looks wrong',
          'Report early, keep the record, and never negotiate alone.')
  ON CONFLICT (course_id, position) DO UPDATE SET title = EXCLUDED.title, summary = EXCLUDED.summary
  RETURNING id INTO v_module;
  INSERT INTO public.skill_course_lessons (module_id, position, title, body_md, duration_minutes) VALUES
  (v_module, 1, 'Report, do not argue',
   $lesson$If a message asks for a fee, an off-platform payment, a password, or a refund of an overpayment: stop replying, keep the message, and report it from the contract or the Report page. Reporting takes a minute and protects the next freelancer too.

Do not try to "handle it quietly". Scam scripts are built to win a private negotiation. The platform can see the contract, the messages and the escrow; a private chat has no record.

**Practice:** find the Report action in your dashboard so you know where it is before you need it.$lesson$, 5),
  (v_module, 2, 'Your own account hygiene',
   $lesson$Use a unique password, turn on two-factor authentication if it is offered, and never share a one-time code. Growlanzo staff never ask for a code or a password.

Check the address bar before you sign in: the only real domain is growlanzo.com. A link in a message can look identical and still go somewhere else. When in doubt, close the message and open the site yourself.

**Practice:** confirm your password manager has an entry for growlanzo.com, and enable 2FA if your account offers it.$lesson$, 5)
  ON CONFLICT (module_id, position) DO UPDATE SET title = EXCLUDED.title, body_md = EXCLUDED.body_md, duration_minutes = EXCLUDED.duration_minutes;

  INSERT INTO public.skill_course_questions (course_id, position, prompt, options, correct_index, explanation) VALUES
  (v_course, 1, 'A client sends a screenshot showing escrow funded, but your workspace shows "awaiting funding". What is true?',
   jsonb_build_array('The contract is funded, start work', 'The contract is not funded; the workspace is the only proof', 'The screenshot is enough if the client is verified', 'Ask the client for a second screenshot'),
   1, 'Only the escrow row in the workspace proves funding. Screenshots are easy to edit.'),
  (v_course, 2, 'A "client" asks you to pay a refundable ₹2,000 verification fee to unlock a ₹50,000 contract. What is this?',
   jsonb_build_array('A normal onboarding step', 'An advance-fee scam', 'A Razorpay requirement', 'A tax deposit'),
   1, 'No legitimate client or platform charges a freelancer to be hired.'),
  (v_course, 3, 'Which request should end the conversation immediately?',
   jsonb_build_array('A request for a written scope', 'A request to move the chat to WhatsApp and pay outside escrow', 'A request for a shorter deadline', 'A request to split the work into milestones'),
   1, 'Off-platform payment removes escrow, the contract record and every protection.'),
  (v_course, 4, 'A new account with no history is urgent about starting today. What do you do?',
   jsonb_build_array('Start immediately to win the client', 'Keep the work on-platform, confirm escrow is funded, and check the profile', 'Send your bank details to speed it up', 'Accept a cheque for more than the agreed amount'),
   1, 'Urgency is pressure to skip checks. Escrow plus a real profile is the check.'),
  (v_course, 5, 'Someone asks you to confirm a Growlanzo login code they "accidentally" received. What is this?',
   jsonb_build_array('A harmless mistake', 'Account takeover attempt — never share the code', 'A support verification', 'A two-factor setup step'),
   1, 'A one-time code is the last lock on your account. Nobody legitimate asks for it.'),
  (v_course, 6, 'An "overpaid" cheque arrives and the client asks for the difference back. What is the risk?',
   jsonb_build_array('None, you keep the difference', 'The original payment can reverse and you lose the money you sent', 'Only a small bank fee', 'The client cannot prove anything'),
   1, 'Overpayment scams rely on the first payment reversing after you refund the difference.'),
  (v_course, 7, 'The fairest way to handle a paid trial task is:',
   jsonb_build_array('Do the full production work free', 'Agree a small paid milestone inside the contract', 'Deliver files before any contract exists', 'Send samples only after payment outside the app'),
   1, 'A small funded milestone proves fit without giving away production work.'),
  (v_course, 8, 'Something looks wrong mid-contract. What is the correct first step?',
   jsonb_build_array('Negotiate privately and keep it quiet', 'Stop, keep the messages, and report it from the contract or Report page', 'Delete the contract', 'Pay the fee and continue'),
   1, 'The platform can see the contract, messages and escrow. A private negotiation has no record.')
  ON CONFLICT (course_id, position) DO UPDATE
    SET prompt = EXCLUDED.prompt, options = EXCLUDED.options,
        correct_index = EXCLUDED.correct_index, explanation = EXCLUDED.explanation;
END $safety$;
