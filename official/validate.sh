#!/bin/bash
# usage: validate <dir>
# Every *.xml in <dir> goes through the UBL 2.1 schema, the EN 16931 rules and the Peppol rules 3.0.22 and 3.1.0.
# Output, one line per file and layer: name <TAB> layer <TAB> pass|fail|warn|not-run <TAB> detail
dir=${1:?directory}
CP=$(ls /jars/*.jar | tr '\n' ':')
work=$(mktemp -d)
cd /rules
shopt -s nullglob
files=("$dir"/*.xml)
[ ${#files[@]} -gt 0 ] || { echo "no files in $dir" >&2; exit 2; }
for f in "${files[@]}"; do
  n=$(basename "$f")
  case "$(head -c 400 "$f" | grep -o '<\(Invoice\|CreditNote\) ' | head -1)" in
    '<Invoice ') xsd=ubl/xsdrt/maindoc/UBL-Invoice-2.1.xsd ;;
    '<CreditNote ') xsd=ubl/xsdrt/maindoc/UBL-CreditNote-2.1.xsd ;;
    *) printf '%s\txsd\tfail\tnot an invoice or credit note\n' "$n"; continue ;;
  esac
  if out=$(xmllint --noout --nonet --schema "$xsd" "$f" 2>&1); then printf '%s\txsd\tpass\t\n' "$n"
  else printf '%s\txsd\tfail\t%s\n' "$n" "$(echo "$out" | head -2 | tr '\n\t' '  ')"; fi
done
for x in cen peppol-3.0.22 peppol-3.1.0; do
  mkdir -p "$work/$x"
  java -XX:+IgnoreUnrecognizedVMOptions -XX:UseSVE=0 -cp "$CP" net.sf.saxon.Transform -s:"$dir" -xsl:/rules/$x.xsl -o:"$work/$x" 2>"$work/$x.err" || true
  for f in "${files[@]}"; do
    n=$(basename "$f"); svrl="$work/$x/$n"
    if [ ! -s "$svrl" ]; then printf '%s\t%s\tnot-run\t%s\n' "$n" "$x" "$(head -c 200 "$work/$x.err" | tr '\n\t' '  ')"; continue; fi
    fatal=$(perl -0777 -ne 'while(/<svrl:failed-assert\b([^>]*)>/g){$a=$1; $id=($a=~/\bid="([^"]*)"/)[0]; $fl=($a=~/\bflag="([^"]*)"/)[0]//"fatal"; print "$id " if $fl ne "warning"}' "$svrl")
    warn=$(perl -0777 -ne 'while(/<svrl:failed-assert\b([^>]*)>/g){$a=$1; $id=($a=~/\bid="([^"]*)"/)[0]; $fl=($a=~/\bflag="([^"]*)"/)[0]//"fatal"; print "$id " if $fl eq "warning"}' "$svrl")
    fired=$(grep -c '<svrl:fired-rule' "$svrl")
    if [ -n "$fatal" ]; then printf '%s\t%s\tfail\t%s\n' "$n" "$x" "$fatal"
    elif [ -n "$warn" ]; then printf '%s\t%s\twarn\t%s\n' "$n" "$x" "$warn"
    elif [ "$fired" -eq 0 ]; then printf '%s\t%s\tnot-run\tno rule fired\n' "$n" "$x"
    else printf '%s\t%s\tpass\trules-fired=%s\n' "$n" "$x" "$fired"; fi
  done
done
rm -rf "$work"
