# Literature accuracy pass

Checked 2026-12-12. The source cap was three primary sources for this lab.

## Fixed

1. `README.md` and `src/ui/weakPanel.ts` previously repeated “across all practically feasible
   parameter regimes” without its object. CL5114, abstract and Sections 3–5, makes that claim for the
   analyzed LDPC-PRC family and concrete parameter sets. The page now states that boundary and does
   not generalize it to every PRC.
2. `src/ui/randomnessPanel.ts` described the frequency and runs tests accurately but left their
   evidentiary limit implicit in the panel introduction. REF001, abstract and Sections 2.1 and 2.3,
   calls testing a first step and says it cannot substitute for cryptanalysis. The panel now says so.
3. The NIST citation omitted Crossref's author suffix. The source data and README now record
   “L E Bassham III,” matching the DOI metadata checked on 2026-12-12.

## No change

1. The page's zero-bit public-key construction and asymptotic/concrete distinction agree with
   CL8325, Construction 2 and the security definitions. The lab already limits its verdict to one
   key distribution at toy browser sizes.
2. The repeated-row equality formula and the Attack-II attribution agree with CL5114, Section 4.2.
   The Challenge's exact 0.7025 result follows independently from its stated `eta = 0.05` rather
   than copying a paper measurement.
3. The page's statement that monobit and runs results do not establish pseudorandomness agrees with
   REF001's scope. The lab uses the two tests as diagnostics, not certification.

No source-read finding changes a pinned vector, cryptographic implementation, verdict outcome, or
headline tested number. No accuracy decision is blocked.
