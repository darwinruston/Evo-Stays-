import { finishTour } from "@/app/account/actions";
import { Tour } from "@/components/Tour";
import { getOrgModules } from "@/lib/modules";
import { TOUR_SHAPE, tourSlides, type TourRole } from "@/lib/tour";

// The welcome tour with this person's own slides: which kind of login they are
// and which parts of the product their company uses.
export async function WelcomeTour({
  organizationId,
  role,
  autoOpen,
  trigger,
}: {
  organizationId: string;
  role: TourRole;
  autoOpen?: boolean;
  trigger?: string;
}) {
  const slides = tourSlides(role, await getOrgModules(organizationId));
  return <Tour slides={slides} shape={TOUR_SHAPE[role]} autoOpen={autoOpen} trigger={trigger} seen={finishTour} />;
}
