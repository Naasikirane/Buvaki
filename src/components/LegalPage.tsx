import React, { useEffect } from 'react';
import { ChevronLeft } from 'lucide-react';

export type LegalPageType = 'about' | 'contact' | 'privacy' | 'terms';

interface LegalPageProps {
  page: LegalPageType;
  onBack: () => void;
  onNavigate: (page: LegalPageType) => void;
}

const PAGE_TITLES: Record<LegalPageType, string> = {
  about: 'About Buvaki',
  contact: 'Contact Us',
  privacy: 'Privacy Policy',
  terms: 'Terms of Service',
};

const NAV_LINKS: Array<{ id: LegalPageType; label: string }> = [
  { id: 'about', label: 'About' },
  { id: 'contact', label: 'Contact' },
  { id: 'privacy', label: 'Privacy Policy' },
  { id: 'terms', label: 'Terms' },
];

export const LegalPage: React.FC<LegalPageProps> = ({
  page,
  onBack,
  onNavigate,
}) => {
  useEffect(() => {
    document.title = `${PAGE_TITLES[page]} — Buvaki`;
  }, [page]);

  return (
    <section className="w-full min-h-screen bg-white pt-14">
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-8 sm:py-12">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-[10px] bg-[#f2f2f2] hover:bg-[#e5e5e5] text-[#0f0f0f] text-sm font-medium transition-colors"
        >
          <ChevronLeft className="w-4 h-4" />
          <span>Back to home</span>
        </button>

        {/* Cross-page quick links */}
        <nav
          aria-label="Site information pages"
          className="mt-6 flex flex-wrap items-center gap-2 border-b border-[#0f0f0f]/10 pb-4"
        >
          {NAV_LINKS.map((link) => {
            const active = page === link.id;
            return (
              <button
                key={link.id}
                type="button"
                onClick={() => onNavigate(link.id)}
                className={`h-8 px-3 rounded-[8px] text-[13px] font-medium transition-colors ${
                  active
                    ? 'bg-[#0f0f0f] text-white'
                    : 'bg-[#f2f2f2] hover:bg-[#e5e5e5] text-[#0f0f0f]'
                }`}
              >
                {link.label}
              </button>
            );
          })}
        </nav>

        <article className="mt-8 space-y-6 text-[#0f0f0f]">
          <header>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">
              {PAGE_TITLES[page]}
            </h1>
            <p className="mt-1.5 text-xs text-[#606060]">
              Last updated: December 25, 2026
            </p>
          </header>

          {page === 'about' && (
            <div className="space-y-4 text-[15px] leading-relaxed text-[#0f0f0f]/85">
              <p>
                <strong>Buvaki</strong> (buvaki.com) is an independent widescreen video
                platform designed for creators and viewers who value clean, fast,
                distraction-free watching.
              </p>
              <p>
                Creators can upload widescreen videos with custom thumbnails, descriptions,
                and hashtags, manage their channel profile, and connect with viewers through
                likes, comments, saves, and follows. Viewers can discover fresh and relevant
                videos through personalized <strong>For you</strong>, <strong>Latest</strong>,
                and <strong>Near You</strong> feeds, aggregated search suggestions, voice
                search, and local watch history.
              </p>
              <h2 className="text-lg font-semibold text-[#0f0f0f] pt-2">
                Our Focus
              </h2>
              <ul className="list-disc pl-5 space-y-2">
                <li>Fast loading and clean widescreen playback across desktop and mobile.</li>
                <li>Relevant discovery tailored by engagement, freshness, language, and region.</li>
                <li>Respect for viewer control, including global Autoplay and local history management.</li>
                <li>Clear policies and honest labeling whenever sponsored content is displayed.</li>
              </ul>
              <h2 className="text-lg font-semibold text-[#0f0f0f] pt-2">
                Founder &amp; Ownership
              </h2>
              <p className="text-sm text-[#0f0f0f]/80">
                Buvaki was founded by <strong>Jun Yasin</strong>. All platform software,
                original design assets, and documentation are maintained under{' '}
                <strong>©JunYasin</strong> and <strong>©buvaki</strong>.
              </p>
            </div>
          )}

          {page === 'contact' && (
            <div className="space-y-4 text-[15px] leading-relaxed text-[#0f0f0f]/85">
              <p>
                Have a question, feedback, partnership inquiry, sponsorship request, or a
                copyright concern? Reach out and we will get back to you as soon as possible.
              </p>
              <div className="p-5 rounded-[12px] bg-[#f8f8f8] border border-[#0f0f0f]/10 space-y-3">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-[#606060]">
                    General &amp; Support
                  </p>
                  <p className="mt-0.5 text-[15px] font-medium text-[#0f0f0f]">
                    contact@buvaki.com
                  </p>
                </div>
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-[#606060]">
                    Website
                  </p>
                  <p className="mt-0.5 text-[15px] font-medium text-[#0f0f0f]">
                    https://buvaki.com
                  </p>
                </div>
              </div>
              <p className="text-sm text-[#606060]">
                For content removal or copyright requests, please include the direct video
                link (URL) and details supporting your request so we can review it promptly.
                Formal legal, trademark, or ownership correspondence for Buvaki (founded by{' '}
                <strong>Jun Yasin</strong>, ©JunYasin / ©buvaki) may also be directed to{' '}
                <strong>contact@buvaki.com</strong>.
              </p>
            </div>
          )}

          {page === 'privacy' && (
            <div className="space-y-4 text-[15px] leading-relaxed text-[#0f0f0f]/85">
              <p>
                This Privacy Policy explains how <strong>Buvaki</strong> (buvaki.com) collects,
                uses, and protects information when you visit or use our website.
              </p>
              <h2 className="text-lg font-semibold text-[#0f0f0f] pt-2">
                1. Information We Collect
              </h2>
              <ul className="list-disc pl-5 space-y-2">
                <li>
                  <strong>Account Information:</strong> If you sign in with Google, we receive
                  basic profile details (such as your name, email address, and profile photo) to
                  create and maintain your Buvaki profile.
                </li>
                <li>
                  <strong>Content &amp; Activity:</strong> Videos, thumbnails, descriptions,
                  comments, likes, saved videos, follows, and notifications you create or
                  interact with on the platform.
                </li>
                <li>
                  <strong>Approximate Region &amp; Language:</strong> We detect an approximate
                  2-letter country code (via Cloudflare request headers or browser timezone/locale)
                  and browser language solely to personalize regional feeds and search relevance.
                </li>
                <li>
                  <strong>Aggregated Search Phrases:</strong> Submitted search terms (excluding
                  emails, URLs, and long numeric sequences) are aggregated into anonymous counts
                  to improve autocomplete suggestions.
                </li>
                <li>
                  <strong>Local Browser Storage:</strong> Watch history, recent searches, feed
                  cache, and your global Autoplay toggle are stored locally in your browser so
                  you can clear them anytime.
                </li>
              </ul>

              <h2 className="text-lg font-semibold text-[#0f0f0f] pt-2">
                2. Cookies &amp; Advertising
              </h2>
              <p>
                Third-party vendors, including Google, may use cookies or similar technologies
                when advertising is enabled to serve ads based on a user&apos;s prior visits to
                this website or other websites. Users may manage personalized advertising
                preferences through their browser settings or Google&apos;s ad settings.
              </p>

              <h2 className="text-lg font-semibold text-[#0f0f0f] pt-2">
                3. Data Controls &amp; Deletion
              </h2>
              <p>
                You can delete your uploaded videos directly from your profile page, clear your
                watch history and recent searches in your browser, or contact us at{' '}
                <strong>contact@buvaki.com</strong> to request account deletion.
              </p>

              <h2 className="text-lg font-semibold text-[#0f0f0f] pt-2">
                4. Operator &amp; Attribution
              </h2>
              <p>
                Buvaki (buvaki.com) is an independent platform founded by{' '}
                <strong>Jun Yasin</strong> (©JunYasin / ©buvaki). Data-controller and privacy
                inquiries may be sent to <strong>contact@buvaki.com</strong>.
              </p>
            </div>
          )}

          {page === 'terms' && (
            <div className="space-y-4 text-[15px] leading-relaxed text-[#0f0f0f]/85">
              <p>
                By accessing or using <strong>Buvaki</strong> (buvaki.com), you agree to these
                Terms of Service. If you do not agree, please do not use the platform.
              </p>
              <h2 className="text-lg font-semibold text-[#0f0f0f] pt-2">
                1. User Content &amp; Responsibility
              </h2>
              <p>
                You retain ownership of the videos and other content you upload to Buvaki. By
                publishing content, you grant Buvaki a non-exclusive license to host, stream,
                and display that content on the platform. You confirm that you hold all rights
                necessary to upload your content.
              </p>
              <h2 className="text-lg font-semibold text-[#0f0f0f] pt-2">
                2. Acceptable Use
              </h2>
              <ul className="list-disc pl-5 space-y-2">
                <li>Do not upload illegal, hateful, sexually explicit, or harmful material.</li>
                <li>Do not upload copyrighted material without permission from the rights holder.</li>
                <li>Do not spam, manipulate view/like counts, or abuse platform APIs.</li>
              </ul>
              <h2 className="text-lg font-semibold text-[#0f0f0f] pt-2">
                3. Moderation &amp; Availability
              </h2>
              <p>
                We reserve the right to remove content or suspend accounts that violate these
                terms or harm the community. Buvaki is provided &ldquo;as is&rdquo; without
                warranties of uninterrupted availability.
              </p>
              <h2 className="text-lg font-semibold text-[#0f0f0f] pt-2">
                4. Intellectual Property &amp; Ownership
              </h2>
              <p>
                Buvaki is founded by <strong>Jun Yasin</strong>. Except for user-uploaded
                content, the Buvaki platform, branding, interface, original artwork, and
                software are protected under copyright held by <strong>Jun Yasin</strong> and{' '}
                <strong>Buvaki</strong> (<strong>©JunYasin</strong> and{' '}
                <strong>©buvaki</strong>).
              </p>
              <h2 className="text-lg font-semibold text-[#0f0f0f] pt-2">
                5. Contact
              </h2>
              <p>
                Questions about these terms may be sent to <strong>contact@buvaki.com</strong>.
              </p>
            </div>
          )}
        </article>

        <footer className="mt-12 pt-6 border-t border-[#0f0f0f]/10 text-xs text-[#606060]">
          ©JunYasin · ©buvaki ({new Date().getFullYear()}). All rights reserved.
        </footer>
      </div>
    </section>
  );
};
