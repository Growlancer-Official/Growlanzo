import { Link } from 'react-router-dom';
import { ArrowLeft, Home, Search } from 'lucide-react';
import { ROUTES } from '../routes';
import { BrandLogo } from '../components/BrandLogo';

export function NotFoundPage() {
  return (
    <div className="min-h-screen bg-cream flex flex-col">
      {/* Premium Header */}
      <header className="bg-white/95  sticky top-0 z-40 border-b border-[#E6E3DB]">
        <div className="max-w-[100rem] mx-auto px-4 sm:px-6 lg:px-8 2xl:px-12 h-16 flex items-center">
          <Link to={ROUTES.HOME} className="flex items-center gap-3 group">
            <BrandLogo variant="wordmark" className="h-8 sm:h-9 transition-transform group-hover:scale-105 w-auto" />
          </Link>
        </div>
      </header>

      {/* Content */}
      <main className="flex-1 flex items-center justify-center p-4">
        <div className="max-w-lg w-full text-center">
          {/* 404 Illustration */}
          <div className="mb-8">
            <div className="inline-flex items-center justify-center h-32 w-32 rounded-full bg-[#EAF5EA] mb-4">
              <Search className="w-16 h-16 text-[#E6E3DB]" />
            </div>
            <h1 className="font-display text-5xl sm:text-6xl font-extrabold text-[#0B0F0C] mb-2">404</h1>
            <p className="text-xl text-[#6A716B]">Page not found</p>
          </div>

          <p className="text-[#6A716B] mb-8 leading-relaxed">
            The page you're looking for doesn't exist or has been moved. 
            Check the URL or try navigating back to the homepage.
          </p>

          {/* Action Buttons */}
          <div className="flex flex-col sm:flex-row gap-4 justify-center">
            <Link
              to={ROUTES.HOME}
              className="inline-flex items-center justify-center gap-3 px-6 py-3 bg-[#14861F] text-white font-bold rounded-xl hover:bg-[#14861F] transition-colors"
            >
              <Home className="w-4 h-4" />
              Back to Home
            </Link>
            <button
              onClick={() => window.history.back()}
              className="inline-flex items-center justify-center gap-3 px-6 py-3 bg-white text-[#0B0F0C] font-bold rounded-xl border border-[#E6E3DB] hover:bg-[#F7F6F2] transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
              Go Back
            </button>
          </div>

          {/* Helpful Links */}
          <div className="mt-12 pt-8 border-t border-[#E6E3DB]">
            <p className="text-sm text-[#6A716B] mb-4">Popular pages:</p>
            <div className="flex flex-wrap gap-3 justify-center">
              <Link
                to={ROUTES.HOW_IT_WORKS}
                className="px-3 py-1.5 bg-[#F7F6F2] text-[#6A716B] text-sm rounded-lg hover:bg-[#E6E3DB] transition-colors"
              >
                How it Works
              </Link>
              <Link
                to={ROUTES.FEATURES}
                className="px-3 py-1.5 bg-[#F7F6F2] text-[#6A716B] text-sm rounded-lg hover:bg-[#E6E3DB] transition-colors"
              >
                Features
              </Link>
              <Link
                to={ROUTES.PRICING}
                className="px-3 py-1.5 bg-[#F7F6F2] text-[#6A716B] text-sm rounded-lg hover:bg-[#E6E3DB] transition-colors"
              >
                Pricing
              </Link>
              <Link
                to={ROUTES.HELP_CENTER}
                className="px-3 py-1.5 bg-[#F7F6F2] text-[#6A716B] text-sm rounded-lg hover:bg-[#E6E3DB] transition-colors"
              >
                Help Center
              </Link>
            </div>
          </div>
        </div>
      </main>

      {/* Footer */}
      <footer className="bg-white border-t border-[#E6E3DB] py-6">
        <div className="max-w-[100rem] mx-auto px-4 text-center">
          <p className="text-[#6A716B] text-sm">
            &copy; {new Date().getFullYear()} Growlanzo. All rights reserved.
          </p>
        </div>
      </footer>
    </div>
  );
}
