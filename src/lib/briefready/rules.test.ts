import { describe, expect, it } from 'vitest';
import { AnalyzeRequestSchema, CATEGORIES } from './types';
import { analyzeRequestWithRules } from './rules';

describe('BriefReady input validation', () => {
  it('rejects empty input', () => {
    const res = AnalyzeRequestSchema.safeParse({ requestText: '' });
    expect(res.success).toBe(false);
  });

  it('rejects input shorter than 10 characters', () => {
    const res = AnalyzeRequestSchema.safeParse({ requestText: 'Make site' });
    expect(res.success).toBe(false);
  });

  it('rejects input longer than 8000 characters', () => {
    const res = AnalyzeRequestSchema.safeParse({ requestText: 'a'.repeat(8001) });
    expect(res.success).toBe(false);
  });

  it('accepts valid input between 10 and 8000 characters', () => {
    const res = AnalyzeRequestSchema.safeParse({
      requestText: 'We need a Home page and a contact form by May 15.',
    });
    expect(res.success).toBe(true);
  });
});

describe('BriefReady core rules', () => {
  it('marks "No online payment" as confirmed and not_wanted, and excludes it from deliverables', () => {
    const result = analyzeRequestWithRules('We need a booking page. No online payment.');
    const paymentPoint = result.points.find(
      (p) => p.quote?.toLowerCase().includes('no online payment')
    );
    expect(paymentPoint).toBeDefined();
    expect(paymentPoint?.label).toBe('confirmed');
    expect(paymentPoint?.polarity).toBe('not_wanted');

    const deliverableQuotes = result.deliverables.map((d) => d.quote.toLowerCase());
    expect(deliverableQuotes.some((q) => q.includes('online payment'))).toBe(false);
  });

  it('handles "We need a form, not a blog" with form wanted and blog not_wanted', () => {
    const result = analyzeRequestWithRules('We need a form, not a blog.');
    const formPoint = result.points.find((p) => p.quote?.toLowerCase().includes('we need a form'));
    const blogPoint = result.points.find((p) => p.quote?.toLowerCase().includes('not a blog'));

    expect(formPoint).toBeDefined();
    expect(formPoint?.label).toBe('confirmed');
    expect(formPoint?.polarity).toBe('wanted');

    expect(blogPoint).toBeDefined();
    expect(blogPoint?.label).toBe('confirmed');
    expect(blogPoint?.polarity).toBe('not_wanted');
  });

  it('rejects AI points whose quote does not exist in the request and overrides AI labels with rules', () => {
    const request = 'We need a Home page with a modern look.';
    const result = analyzeRequestWithRules(request, [
      {
        category: 'budget',
        polarity: 'wanted',
        summary: 'Budget is $5,000',
        quote: '$5,000', // Hallucinated quote not in request!
      },
      {
        category: 'design',
        polarity: 'wanted',
        summary: 'Modern design style',
        quote: 'modern look', // Exists in request, but vague -> must be Unclear
      },
    ]);

    const budgetPoints = result.points.filter((p) => p.category === 'budget');
    expect(budgetPoints).toHaveLength(1);
    expect(budgetPoints[0].label).toBe('missing');
    expect(budgetPoints[0].quote).toBeNull();

    const designPoints = result.points.filter((p) => p.category === 'design');
    expect(designPoints.some((p) => p.label === 'unclear')).toBe(true);
    expect(designPoints.some((p) => p.label === 'confirmed')).toBe(false);
  });

  it('always covers all 8 required categories', () => {
    const result = analyzeRequestWithRules('Need a landing page.');
    const covered = new Set(result.points.map((p) => p.category));
    for (const cat of CATEGORIES) {
      expect(covered.has(cat)).toBe(true);
    }
  });
});

describe('20 different vague client requests', () => {
  const vagueRequests: Array<{ name: string; text: string; expectUnclearCategories: string[]; expectMissingCategories: string[] }> = [
    {
      name: '1. Modern cafe site quickly',
      text: 'Hi, I run a cafe and need a modern website quickly. Maybe a menu page?',
      expectUnclearCategories: ['design', 'deadline', 'pages'],
      expectMissingCategories: ['budget', 'definition_of_done'],
    },
    {
      name: '2. Dentist ASAP low budget',
      text: 'Dental clinic needs a clean site ASAP. Low budget, around $500 maybe.',
      expectUnclearCategories: ['design', 'deadline', 'budget'],
      expectMissingCategories: ['pages', 'definition_of_done'],
    },
    {
      name: '3. SaaS landing page soon',
      text: 'We are a B2B SaaS startup. Need a sleek landing page soon, not sure on budget yet.',
      expectUnclearCategories: ['design', 'deadline', 'budget'],
      expectMissingCategories: ['content', 'definition_of_done'],
    },
    {
      name: '4. Plumber simple site',
      text: 'Just a simple site for local homeowners with a contact form. No online payment. Need it fast.',
      expectUnclearCategories: ['design', 'deadline'],
      expectMissingCategories: ['budget', 'definition_of_done'],
    },
    {
      name: '5. Photographer portfolio',
      text: 'Need a minimal portfolio with a gallery. We have photos. Budget is flexible.',
      expectUnclearCategories: ['design', 'budget'],
      expectMissingCategories: ['deadline', 'definition_of_done'],
    },
    {
      name: '6. Wedding planner maybe blog',
      text: 'Looking for a nice website for couples. Maybe a blog and some pages. Launch soon.',
      expectUnclearCategories: ['design', 'pages', 'deadline'],
      expectMissingCategories: ['budget', 'definition_of_done'],
    },
    {
      name: '7. Fitness coach booking',
      text: 'Personal trainer needs booking calendar and pricing page. Clean look, affordable price.',
      expectUnclearCategories: ['design', 'budget'],
      expectMissingCategories: ['deadline', 'definition_of_done'],
    },
    {
      name: '8. Law firm professional',
      text: 'Law firm wants a professional multi-page site for corporate clients. Timeline TBD.',
      expectUnclearCategories: ['design', 'deadline'],
      expectMissingCategories: ['budget', 'definition_of_done'],
    },
    {
      name: '9. Bakery fresh design',
      text: 'Local bakery needs a fresh site with menu and map. Probably next month, around $800.',
      expectUnclearCategories: ['design', 'deadline', 'budget'],
      expectMissingCategories: ['definition_of_done'],
    },
    {
      name: '10. Tutor cheap site',
      text: 'Math tutor for high school students. Need a basic site with a form, not a blog. Cheap please.',
      expectUnclearCategories: ['design', 'budget'],
      expectMissingCategories: ['deadline', 'definition_of_done'],
    },
    {
      name: '11. Dog walker fast',
      text: 'Dog walking business for busy families. Need it quick, maybe 3 or a few pages.',
      expectUnclearCategories: ['deadline', 'pages'],
      expectMissingCategories: ['budget', 'definition_of_done'],
    },
    {
      name: '12. Real estate search',
      text: 'Real estate agent wants property search and gallery. Modern feel, open to ideas on cost.',
      expectUnclearCategories: ['design'],
      expectMissingCategories: ['deadline', 'definition_of_done'],
    },
    {
      name: '13. Restaurant no delivery',
      text: 'Restaurant site with menu page and reservation form. No checkout. Need it ASAP.',
      expectUnclearCategories: ['deadline'],
      expectMissingCategories: ['budget', 'definition_of_done'],
    },
    {
      name: '14. Podcast simple page',
      text: 'Podcast needs a simple landing page with newsletter signup. Launch eventually.',
      expectUnclearCategories: ['design', 'deadline'],
      expectMissingCategories: ['budget', 'definition_of_done'],
    },
    {
      name: '15. Freelancer portfolio copy',
      text: 'Consultant needs About and Contact pages. Need copywriting too. Budget roughly $1,200.',
      expectUnclearCategories: ['budget'],
      expectMissingCategories: ['deadline', 'definition_of_done'],
    },
    {
      name: '16. Nonprofit donation',
      text: 'Nonprofit for students wants a clean site with online payment for donations. Soon.',
      expectUnclearCategories: ['design', 'deadline'],
      expectMissingCategories: ['budget', 'definition_of_done'],
    },
    {
      name: '17. Event registration',
      text: 'Annual conference needs landing page and signup form. Live on our domain by May 20, maybe.',
      expectUnclearCategories: ['deadline'],
      expectMissingCategories: ['budget', 'design'],
    },
    {
      name: '18. Hardware shop catalog',
      text: 'Local hardware store wants product list and map. No login needed. Affordable budget.',
      expectUnclearCategories: ['budget'],
      expectMissingCategories: ['deadline', 'definition_of_done'],
    },
    {
      name: '19. Therapist calm site',
      text: 'Therapist for young adults. Need booking and FAQ page. Simple design, no rush.',
      expectUnclearCategories: ['design', 'deadline'],
      expectMissingCategories: ['budget', 'definition_of_done'],
    },
    {
      name: '20. Local band merch',
      text: 'Indie band wants a cool site with videos and maybe a store later. Budget around $600.',
      expectUnclearCategories: ['design', 'pages', 'budget'],
      expectMissingCategories: ['deadline', 'definition_of_done'],
    },
  ];

  for (const tc of vagueRequests) {
    it(tc.name, () => {
      const result = analyzeRequestWithRules(tc.text);

      for (const cat of tc.expectUnclearCategories) {
        const hasUnclear = result.points.some((p) => p.category === cat && p.label === 'unclear');
        expect(hasUnclear, `Expected ${cat} to be unclear in "${tc.name}"`).toBe(true);
      }

      for (const cat of tc.expectMissingCategories) {
        const catPoints = result.points.filter((p) => p.category === cat);
        expect(
          catPoints.every((p) => p.label === 'missing' && p.quote === null),
          `Expected ${cat} to be missing with null quote in "${tc.name}"`
        ).toBe(true);
      }

      // Every confirmed or unclear point must have a verbatim quote in the request
      for (const pt of result.points) {
        if (pt.label === 'missing') {
          expect(pt.quote).toBeNull();
        } else {
          expect(pt.quote).not.toBeNull();
          expect(tc.text.includes(pt.quote as string)).toBe(true);
        }
      }
    });
  }
});
