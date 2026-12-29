FROM maven:3.9-eclipse-temurin-21 AS deps
COPY pom.xml /p/pom.xml
RUN cd /p && mvn -q dependency:copy-dependencies -DoutputDirectory=/jars
FROM eclipse-temurin:21-jre
RUN apt-get update && apt-get install -y --no-install-recommends curl unzip libxml2-utils ca-certificates python3 && rm -rf /var/lib/apt/lists/*
COPY --from=deps /jars /jars
WORKDIR /rules
RUN set -e; \
 curl -fsSL -o s.zip https://repo1.maven.org/maven2/name/dmaus/schxslt/schxslt/1.10.1/schxslt-1.10.1-xslt-only.zip && unzip -q s.zip -d schxslt && rm s.zip; \
 curl -fsSL -o ubl.zip https://docs.oasis-open.org/ubl/os-UBL-2.1/UBL-2.1.zip && unzip -q ubl.zip 'xsdrt/*' -d ubl && rm ubl.zip; \
 for v in 3.0.22 3.1.0; do mkdir -p peppol-$v; curl -fsSL -o peppol-$v/PEPPOL-EN16931-UBL.sch https://raw.githubusercontent.com/OpenPeppol/peppol-bis-invoice-3/$v/rules/sch/PEPPOL-EN16931-UBL.sch; done; \
 curl -fsSL -o CEN-EN16931-UBL.sch https://raw.githubusercontent.com/ConnectingEurope/eInvoicing-EN16931/validation-1.3.17/ubl/schematron/preprocessed/EN16931-UBL-validation-preprocessed.sch
RUN set -e; CP=$(ls /jars/*.jar | tr '\n' ':'); S=$(find /rules/schxslt -path '*2.0/pipeline-for-svrl.xsl'); \
 java -XX:+IgnoreUnrecognizedVMOptions -XX:UseSVE=0 -cp $CP net.sf.saxon.Transform -s:CEN-EN16931-UBL.sch -xsl:$S -o:cen.xsl; \
 for v in 3.0.22 3.1.0; do java -XX:+IgnoreUnrecognizedVMOptions -XX:UseSVE=0 -cp $CP net.sf.saxon.Transform -s:peppol-$v/PEPPOL-EN16931-UBL.sch -xsl:$S -o:peppol-$v.xsl; done
COPY validate.sh oracle.py lists.pl /usr/local/bin/
RUN chmod +x /usr/local/bin/validate.sh /usr/local/bin/oracle.py
ENTRYPOINT ["/bin/bash", "-c", "validate.sh \"$1\" && python3 -I /usr/local/bin/oracle.py \"$1\"", "--"]
