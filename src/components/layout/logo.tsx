import { MapPin } from 'lucide-react';

type LogoMarkProps = {
size?: number;
};

export function LogoMark({ size = 24 }: LogoMarkProps) {
return ( <MapPin
   size={size}
   strokeWidth={2}
   aria-label="Orbit"
 />
);
}
