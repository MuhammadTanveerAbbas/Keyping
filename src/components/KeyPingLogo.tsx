type KeyPingLogoProps = {
 size?: number;
};

export function KeyPingLogo({ size = 28 }: KeyPingLogoProps) {
 return (
  <img 
   src="/Keyping.png" 
   alt="KeyPing logo" 
   width={size} 
   height={size}
   className="shrink-0"
  />
 );
}
