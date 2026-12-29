FROM maven:3.9-eclipse-temurin-21 AS deps
COPY pom.xml /p/pom.xml
RUN cd /p && mvn -q dependency:copy-dependencies -DoutputDirectory=/jars
FROM eclipse-temurin:21-jre
RUN apt-get update && apt-get install -y --no-install-recommends curl unzip libxml2-utils ca-certificates python3 && rm -rf /var/lib/apt/lists/*
COPY --from=deps /jars /jars
WORKDIR /rules
RUN set -e; \
 fetch() { curl -fsSL -o "$1" "$2"; echo "$3  $1" | sha256sum -c -; }; \
 fetch s.zip https://repo1.maven.org/maven2/name/dmaus/schxslt/schxslt/1.10.1/schxslt-1.10.1-xslt-only.zip b5d5956e78750a2fcd954bee1719c7a3c7ecda18f3e9bdd55d024744f27af762; \
 unzip -q s.zip -d schxslt && rm s.zip; \
 fetch ubl.zip https://docs.oasis-open.org/ubl/os-UBL-2.1/UBL-2.1.zip 60b80d76394a8a2add90723ecb8e0e2e9d826775de9749df37a72d60703f86ed; \
 unzip -q ubl.zip 'xsdrt/*' -d ubl && rm ubl.zip; \
 mkdir -p peppol-3.0.22 peppol-3.1.0; \
 fetch peppol-3.0.22/PEPPOL-EN16931-UBL.sch https://raw.githubusercontent.com/OpenPeppol/peppol-bis-invoice-3/3.0.22/rules/sch/PEPPOL-EN16931-UBL.sch f637444fab75a6da7e5004f94a6de8e71383ef5658dafe6c68925103b17ea148; \
 fetch peppol-3.1.0/PEPPOL-EN16931-UBL.sch https://raw.githubusercontent.com/OpenPeppol/peppol-bis-invoice-3/3.1.0/rules/sch/PEPPOL-EN16931-UBL.sch 6436303f7a2c1a4bf5eddd5c89fb0c60e2d563cd725f2ab12b2fd5ad98680ad6; \
 fetch CEN-EN16931-UBL.sch https://raw.githubusercontent.com/ConnectingEurope/eInvoicing-EN16931/validation-1.3.17/ubl/schematron/preprocessed/EN16931-UBL-validation-preprocessed.sch 64b93f26acadd19de9792cec9e085628271c6fe3870ecacbf4e7271272f2ef08
RUN set -e; CP=$(ls /jars/*.jar | tr '\n' ':'); S=$(find /rules/schxslt -path '*2.0/pipeline-for-svrl.xsl'); \
 java -XX:+IgnoreUnrecognizedVMOptions -XX:UseSVE=0 -cp $CP net.sf.saxon.Transform -s:CEN-EN16931-UBL.sch -xsl:$S -o:cen.xsl; \
 for v in 3.0.22 3.1.0; do java -XX:+IgnoreUnrecognizedVMOptions -XX:UseSVE=0 -cp $CP net.sf.saxon.Transform -s:peppol-$v/PEPPOL-EN16931-UBL.sch -xsl:$S -o:peppol-$v.xsl; done
COPY validate.sh oracle.py lists.pl /usr/local/bin/
RUN chmod +x /usr/local/bin/validate.sh /usr/local/bin/oracle.py
ENTRYPOINT ["/bin/bash", "-c", "validate.sh \"$1\" && python3 -I /usr/local/bin/oracle.py \"$1\"", "--"]
