export type Role = { title: string; duration: string };
export type Job = {
  /** stop on the street, see lib/street.ts */
  id: string;
  /** where it sits in the career tower */
  floor: string;
  company: string;
  location: string;
  years: string;
  summary: string;
  roles: Role[];
  highlights: string[];
};

/** Every job, newest first. */
export const jobs: Job[] = [
  {
    id: "job-pwc",
    floor: "Floors 4 to 6",
    company: "PwC India",
    years: "Nov 2020 to now",
    summary: "I lead delivery and frontend architecture for large shops and apps, and mentor 20+ engineers.",
    location: "Chennai, India",
    roles: [
      { title: "Manager (Technical / Delivery)", duration: "May 2025 to now" },
      { title: "Senior Associate", duration: "Apr 2022 to Apr 2025" },
      { title: "Associate", duration: "Nov 2020 to Mar 2022" },
    ],
    highlights: [
      "Lead delivery and technical execution for large-scale digital platforms across e-commerce, retail, travel, and content.",
      "Manage and mentor 20+ engineers: delivery predictability, code quality, and continuous skill development.",
      "Own frontend architecture (Next.js, React, AEM, Magento) aligned to business outcomes.",
      "Extended the stack to React Native, shipping cross-platform mobile experiences alongside web, with a shared component and design-token foundation.",
      "Cross-team collaboration with product, design, backend, QA, and regional stakeholders.",
      "Improve performance, SEO, and scalability via component-driven architecture.",
      "Promoted from contract to permanent based on consistent delivery and technical leadership.",
    ],
  },
  {
    id: "job-truetech",
    floor: "Floor 3",
    company: "Truetech Solutions",
    years: "Sep 2019 to Oct 2020",
    summary: "Delivered Magento 2 and AEM frontends for large clients, which led to a permanent role at PwC India.",
    location: "Chennai, India",
    roles: [{ title: "Frontend Developer", duration: "Sep 2019 to Oct 2020" }],
    highlights: [
      "Delivered Magento 2 and AEM frontend implementations for enterprise clients.",
      "Recognised for technical contribution and reliability, a pathway to a permanent role at PwC India.",
      "Built responsive web interfaces with HTML, CSS, JavaScript, and Bootstrap.",
    ],
  },
  {
    id: "job-springbord",
    floor: "Floor 2",
    company: "Springbord Systems",
    years: "Mar to Aug 2019",
    summary: "Built and looked after web apps, and turned designers' mockups into working pages.",
    location: "Chennai, India",
    roles: [{ title: "PHP Web Developer", duration: "Mar 2019 to Aug 2019" }],
    highlights: [
      "Developed and maintained web apps with PHP, Laravel, HTML, CSS, and JavaScript.",
      "Feature delivery and production issue resolution.",
      "Worked with designers to translate UI/UX mockups into functional interfaces.",
    ],
  },
  {
    id: "job-vedang",
    floor: "Floor 1",
    company: "Vedang Consultancy",
    years: "Oct 2018 to Feb 2019",
    summary: "Built PHP applications with Laravel and Bootstrap, and helped design the databases.",
    location: "Chennai, India",
    roles: [{ title: "Executive Software Developer", duration: "Oct 2018 to Feb 2019" }],
    highlights: [
      "Built PHP-based applications with Laravel and Bootstrap.",
      "Collaborated with senior engineers to deliver client requirements on time.",
      "Assisted in database design and implementation.",
    ],
  },
  {
    id: "job-codeafterbuild",
    floor: "Ground floor",
    company: "CodeAfterBuild",
    years: "Oct 2016 to Sep 2018",
    summary: "My first job. I learned web and backend basics by building with PHP, Laravel and JavaScript.",
    location: "Nagercoil, India",
    roles: [{ title: "PHP Web Developer", duration: "Oct 2016 to Sep 2018" }],
    highlights: [
      "Started as a junior dev and built strong fundamentals in web and backend.",
      "Implemented UI features and backend logic in PHP, Laravel, HTML, CSS, JavaScript.",
      "Learned version control and collaborative workflows.",
    ],
  },
];
