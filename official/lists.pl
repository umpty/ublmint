# Prints the code lists that the official rule files contain: name, then the codes.
use strict;
use warnings;
local $/;
sub slurp { open(my $fh, '<', $_[0]) or die "$_[0]: $!"; my $text = <$fh>; close $fh; $text }
my $cen = slurp('/rules/CEN-EN16931-UBL.sch');
for my $pair (['currency', 'BR-CL-04'], ['country', 'BR-CL-14'], ['unit', 'BR-CL-23'], ['registration', 'BR-CL-11']) {
  my ($name, $id) = @$pair;
  if ($cen =~ /id="$id"[^>]*?test="[^"]*?contains\(\s*' ([A-Za-z0-9 ]+) '/s) { print "$name\t$1\n" } else { print "$name\tMISSING\n" }
}
for my $version ('3.0.22', '3.1.0') {
  my $peppol = slurp("/rules/peppol-$version/PEPPOL-EN16931-UBL.sch");
  if ($peppol =~ /name="eaid"\s+value="tokenize\(\s*'([0-9 ]+)'/s) { print "address-$version\t$1\n" } else { print "address-$version\tMISSING\n" }
}
